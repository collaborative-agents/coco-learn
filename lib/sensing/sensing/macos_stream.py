"""Persistent ScreenCaptureKit streams for background and on-demand frames."""

from __future__ import annotations

import logging
import threading
import time
from concurrent.futures import Future
from dataclasses import dataclass
from functools import lru_cache

from PIL import Image
from sensing.macos_capture import _has_permission, autorelease_pool

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class StreamFrame:
    width: int
    height: int
    stride: int
    pixels: bytes
    captured_at: float

    def to_image(self) -> Image.Image:
        # Only saved interactions need color conversion. Ignore row padding.
        return Image.frombytes(
            "RGB", (self.width, self.height), self.pixels, "raw", "BGRX", self.stride, 1
        )


def _copy_frame(buffer, captured_at: float) -> StreamFrame:
    import Quartz as cv

    if cv.CVPixelBufferGetPixelFormatType(buffer) != cv.kCVPixelFormatType_32BGRA:
        raise ValueError("Unexpected screen pixel format")
    flags = cv.kCVPixelBufferLock_ReadOnly
    if cv.CVPixelBufferLockBaseAddress(buffer, flags) != 0:
        raise RuntimeError("Could not lock screen pixels")
    try:
        width = cv.CVPixelBufferGetWidth(buffer)
        height = cv.CVPixelBufferGetHeight(buffer)
        stride = cv.CVPixelBufferGetBytesPerRow(buffer)
        base = cv.CVPixelBufferGetBaseAddress(buffer)
        # Never retain a native buffer, sample or memoryview beyond the callback.
        pixels = bytes(base.as_buffer(stride * height))
        return StreamFrame(width, height, stride, pixels, captured_at)
    finally:
        cv.CVPixelBufferUnlockBaseAddress(buffer, flags)


def _error(error):
    import ScreenCaptureKit as kit

    kind = (
        PermissionError
        if error.code() == kit.SCStreamErrorUserDeclined
        else RuntimeError
    )
    return kind(str(error.localizedDescription()))


@lru_cache(maxsize=1)
def _receiver_class():
    import CoreMedia as cm
    import ScreenCaptureKit as kit
    from Foundation import NSObject

    class CocoDisplayOutput(
        NSObject, protocols=[kit.SCStreamOutput, kit.SCStreamDelegate]
    ):
        def stream_didStopWithError_(self, stream, error):
            self.failure = _error(error)

        def stream_didOutputSampleBuffer_ofType_(self, stream, sample, kind):
            if kind != kit.SCStreamOutputTypeScreen or self.failure:
                return
            try:
                with autorelease_pool():
                    attachments = cm.CMSampleBufferGetSampleAttachmentsArray(
                        sample, False
                    )
                    if not attachments:
                        return
                    status = attachments[0].get(kit.SCStreamFrameInfoStatus)
                    if status == kit.SCFrameStatusStopped:
                        self.failure = RuntimeError("Display stream stopped")
                        return
                    if status not in (
                        kit.SCFrameStatusIdle,
                        kit.SCFrameStatusComplete,
                        kit.SCFrameStatusStarted,
                    ):
                        self.latest = None
                        return
                    pts = cm.CMSampleBufferGetPresentationTimeStamp(sample)
                    now = cm.CMClockGetTime(cm.CMClockGetHostTimeClock())
                    age = cm.CMTimeGetSeconds(cm.CMTimeSubtract(now, pts))
                    if not -0.1 <= age <= 5:
                        self.latest = None
                        return
                    observed_at = time.time() - max(age, 0)
                    if status == kit.SCFrameStatusIdle:
                        # A timestamped idle sample confirms unchanged pixels.
                        # Keep the original capture timestamp for interaction history.
                        if self.latest is not None:
                            self.confirmed_at = observed_at
                        return
                    buffer = cm.CMSampleBufferGetImageBuffer(sample)
                    if buffer is None:
                        self.latest = None
                        return
                    self.latest = _copy_frame(buffer, observed_at)
                    self.confirmed_at = observed_at
                    self.start_deadline = None
            except Exception as exc:
                # Do not hold a traceback containing the native sample.
                self.failure = RuntimeError(str(exc))

    return CocoDisplayOutput


def _start_display(display, fps):
    import CoreMedia as cm
    import Quartz as cv
    import ScreenCaptureKit as kit

    receiver = _receiver_class().alloc().init()
    receiver.latest = None
    receiver.confirmed_at = 0.0
    receiver.failure = None
    receiver.start_deadline = time.monotonic() + 5
    content_filter = kit.SCContentFilter.alloc().initWithDisplay_excludingWindows_(
        display, []
    )
    config = kit.SCStreamConfiguration.alloc().init()
    scale = content_filter.pointPixelScale()
    config.setWidth_(round(display.frame().size.width * scale))
    config.setHeight_(round(display.frame().size.height * scale))
    config.setPixelFormat_(cv.kCVPixelFormatType_32BGRA)
    config.setMinimumFrameInterval_(cm.CMTimeMake(1, fps))
    config.setQueueDepth_(3)
    config.setShowsCursor_(False)
    stream = kit.SCStream.alloc().initWithFilter_configuration_delegate_(
        content_filter, config, receiver
    )
    ok, error = stream.addStreamOutput_type_sampleHandlerQueue_error_(
        receiver, kit.SCStreamOutputTypeScreen, None, None
    )
    if not ok:
        raise _error(error)

    def started(error):
        if error is not None:
            receiver.failure = _error(error)

    stream.startCaptureWithCompletionHandler_(started)
    return stream, receiver


def _display_key(monitor):
    return tuple(monitor[k] for k in ("left", "top", "width", "height"))


class BackgroundStreams:
    """One stream per display. Serialize stream lifecycle changes across callers."""

    def __init__(self, fps):
        self.fps = fps
        self._streams = {}
        self._lock = threading.Lock()
        self._retry_at = {}
        self._denied = False
        self._closed = False
        self._paused = False
        self._pending = None

    def _display(self, key):
        import ScreenCaptureKit as kit

        if self._pending is None:
            pending = Future()

            def ready(content, error):
                if error is not None:
                    pending.set_exception(_error(error))
                else:
                    pending.set_result(content)

            kit.SCShareableContent.getShareableContentExcludingDesktopWindows_onScreenWindowsOnly_completionHandler_(
                True, True, ready
            )
            self._pending = pending
        # Poll on the next tick while enumeration is in flight. Never block
        # other displays or queue more requests behind a stalled callback.
        if not self._pending.done():
            return None
        pending, self._pending = self._pending, None
        content = pending.result()
        for display in content.displays():
            rect = display.frame()
            if (rect.origin.x, rect.origin.y, rect.size.width, rect.size.height) == key:
                return display
        raise RuntimeError("ScreenCaptureKit could not find the requested display")

    def latest(self, monitor, *, on_demand=False):
        with self._lock, autorelease_pool():
            if self._closed or (on_demand and self._paused):
                return None
            self._paused = False
            if not _has_permission():
                self._stop()
                self._denied = False
                raise PermissionError("Screen Recording permission is missing")
            if self._denied:
                raise PermissionError("Screen capture was declined")
            key = _display_key(monitor)
            try:
                if key not in self._streams:
                    if time.monotonic() < self._retry_at.get(key, 0):
                        return None
                    display = self._display(key)
                    if display is None:
                        return None
                    self._streams[key] = _start_display(display, self.fps)
                _, receiver = self._streams[key]
                if receiver.failure:
                    raise receiver.failure
                deadline = receiver.start_deadline
                if deadline is not None and time.monotonic() > deadline:
                    raise TimeoutError("No initial frame from display stream")
                return receiver.latest
            except PermissionError:
                self._denied = True
                self._stop()
                raise
            except Exception:
                self._retry_at[key] = time.monotonic() + 5
                self._stop(key)
                raise

    def current(self, monitor, timeout=3.0):
        """Wait for a new frame or native confirmation of unchanged pixels."""
        key = _display_key(monitor)
        requested = time.time()
        start = time.monotonic()
        retried = False
        while time.monotonic() - start < timeout:
            with self._lock, autorelease_pool():
                if self._closed:
                    raise RuntimeError("Display stream closed")
                if self._denied:
                    raise PermissionError("Screen capture was declined")
                pair = self._streams.get(key)
                if pair:
                    _, receiver = pair
                    if receiver.failure:
                        raise receiver.failure
                    confirmed = receiver.confirmed_at
                    frame = receiver.latest
                    if frame is not None and confirmed >= requested:
                        if not _has_permission():
                            raise PermissionError(
                                "Screen Recording permission is missing"
                            )
                        return frame, max(confirmed, frame.captured_at)
                    # A silent stream cannot prove freshness. Reopen it once
                    # to obtain an initial frame, even on a static desktop.
                    if (
                        not retried
                        and receiver.start_deadline is None
                        and time.monotonic() - start >= 1.0
                    ):
                        self._stop(key)
                        retried = True
                        pair = None
            if not pair:
                self.latest(monitor, on_demand=True)
            time.sleep(0.025)
        raise TimeoutError("No fresh display sample")

    def _stop(self, key=None):
        for display in list(self._streams):
            if key is not None and key != display:
                continue
            stream, receiver = self._streams.pop(display)
            try:
                stream.stopCaptureWithCompletionHandler_(None)
            except Exception:
                log.warning("Could not stop display stream", exc_info=True)
            receiver.latest = None

    def pause(self):
        with self._lock, autorelease_pool():
            self._stop()
            self._retry_at.clear()
            self._paused = True
            self._pending = None

    def close(self):
        with self._lock, autorelease_pool():
            self._closed = True
            self._pending = None
            self._stop()
