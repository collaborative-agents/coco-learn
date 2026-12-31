"""Permission-aware screen capture owned entirely by the sensing process."""

from __future__ import annotations

import io
import sys
import threading
import time
from concurrent.futures import Future
from dataclasses import dataclass
from functools import lru_cache
from typing import Any

from PIL import Image

if sys.platform == "darwin":
    from objc import autorelease_pool
else:
    # Non-macOS tests use an injected capture backend.
    from contextlib import nullcontext as autorelease_pool


@dataclass(frozen=True)
class CapturedFrame:
    width: int
    height: int
    rgb: bytes


def _has_permission() -> bool:
    import Quartz

    # A check never prompts. Consent is granted explicitly in macOS settings;
    # background capture must not request it or repeatedly reopen a dialog.
    return bool(Quartz.CGPreflightScreenCaptureAccess())


class _ScreenCaptureKit:
    def __init__(self):
        import ScreenCaptureKit

        self.kit = ScreenCaptureKit

    def start(self, monitor: dict, completion) -> None:
        kit = self.kit
        if not hasattr(kit, "SCScreenshotManager"):
            # ScreenCaptureKit screenshots require macOS 14. Older systems keep
            # MSS, but only after the same non-prompting permission check.
            import mss

            with mss.mss() as capture:
                frame = capture.grab(monitor)
                completion(CapturedFrame(frame.width, frame.height, frame.rgb), None)
            return

        rect = (
            (monitor["left"], monitor["top"]),
            (monitor["width"], monitor["height"]),
        )

        def captured(image, error):
            if error is not None:
                message = str(error.localizedDescription())
                error = (
                    PermissionError(message)
                    if error.code() == kit.SCStreamErrorUserDeclined
                    else RuntimeError(message)
                )
            completion(image, error)

        manager = kit.SCScreenshotManager
        if hasattr(manager, "captureImageInRect_completionHandler_"):
            # macOS 15.2+: rectangle capture preserves native pixel dimensions
            # and needs no display enumeration or shared mutable capture context.
            manager.captureImageInRect_completionHandler_(rect, captured)
            return

        # macOS 14–15.1: select the exact display and request backing pixels.
        def content_ready(content, error):
            # This older API registers the screenshot callback on a different
            # thread, outside the requesting worker's autorelease pool.
            with autorelease_pool():
                capture_display(content, error)

        def capture_display(content, error):
            if error is not None:
                captured(None, error)
                return
            try:
                display = next(
                    (
                        display
                        for display in content.displays()
                        if (
                            display.frame().origin.x,
                            display.frame().origin.y,
                            display.frame().size.width,
                            display.frame().size.height,
                        )
                        == (
                            monitor["left"],
                            monitor["top"],
                            monitor["width"],
                            monitor["height"],
                        )
                    ),
                    None,
                )
                if display is None:
                    raise RuntimeError("The requested display is no longer active")
                import Quartz

                config = kit.SCStreamConfiguration.alloc().init()
                config.setWidth_(Quartz.CGDisplayPixelsWide(display.displayID()))
                config.setHeight_(Quartz.CGDisplayPixelsHigh(display.displayID()))
                config.setShowsCursor_(False)
                content_filter = (
                    kit.SCContentFilter.alloc().initWithDisplay_excludingWindows_(
                        display, []
                    )
                )
                manager.captureImageWithFilter_configuration_completionHandler_(
                    content_filter, config, captured
                )
            except Exception as exc:
                completion(None, exc)

        kit.SCShareableContent.getShareableContentExcludingDesktopWindows_onScreenWindowsOnly_completionHandler_(
            True, True, content_ready
        )

    @staticmethod
    def frame(image) -> CapturedFrame:
        if isinstance(image, CapturedFrame):
            return image
        import AppKit

        bitmap = AppKit.NSBitmapImageRep.alloc().initWithCGImage_(image)
        encoded = bitmap.representationUsingType_properties_(
            AppKit.NSBitmapImageFileTypePNG, {}
        )
        if encoded is None:
            raise RuntimeError("ScreenCaptureKit returned an unusable image")
        with Image.open(io.BytesIO(bytes(encoded))) as source:
            rgb = source.convert("RGB")
            return CapturedFrame(rgb.width, rgb.height, rgb.tobytes())


class MacOSCapture:
    """Serialize native requests and keep timed-out requests from piling up.

    A timeout abandons its image, not the native callback. Until that callback
    completes, no replacement is started. Permission denials stop new requests
    until access is toggled off/on or sensing restarts. No consent API is called.
    """

    def __init__(
        self,
        *,
        permission_check=None,
        native_factory=None,
        timeout=3.0,
        retry_delay=5.0,
    ):
        self._permission_check = permission_check or _has_permission
        self._native_factory = native_factory or _ScreenCaptureKit
        self._native = None
        self._lock = threading.Lock()
        self._pending: Future | None = None
        self._permission_missing = False
        self._permission_blocked = False
        self._retry_after = 0.0
        self.timeout = timeout
        self.retry_delay = retry_delay

    def grab(self, monitor: dict) -> CapturedFrame:
        # Registering the native block can retain the callback, its Future
        # and the CGImage backing it. Drain on every worker request, including
        # errors and timeouts, after copying the pixels into Python bytes.
        with autorelease_pool():
            return self._grab(monitor)

    def _grab(self, monitor: dict) -> CapturedFrame:
        deadline = time.monotonic() + self.timeout
        started = False
        if not self._lock.acquire(timeout=self.timeout):
            raise TimeoutError("Another native capture is still in progress")
        try:
            if not self._permission_check():
                self._permission_missing = True
                raise PermissionError(
                    "Screen Recording is not granted to sensing's responsible app. "
                    "Enable access in macOS settings and restart Coco or the standalone sensing process."
                )
            if self._permission_missing:
                self._permission_missing = False
                self._permission_blocked = False
                self._retry_after = 0.0
            if self._permission_blocked:
                raise PermissionError(
                    "Screen capture was declined; update Screen Recording access and restart sensing"
                )
            if self._pending is not None and not self._pending.done():
                raise TimeoutError(
                    "Previous native capture has not completed; no new request was started"
                )
            if time.monotonic() < self._retry_after:
                raise TimeoutError(
                    "Native capture is recovering; no new request was started"
                )
            # Discard late results: they must never be saved as a new frame.
            self._pending = None
            if self._native is None:
                self._native = self._native_factory()
            pending: Future = Future()
            self._pending = pending

            def completed(image: Any, error: Exception | None):
                if isinstance(error, PermissionError):
                    self._permission_blocked = True
                pending.set_result((image, error))

            started = True
            try:
                self._native.start(monitor, completed)
            except Exception:
                self._pending = None
                raise
            image, error = pending.result(timeout=max(0.0, deadline - time.monotonic()))
            self._pending = None
            if error is not None:
                raise error
            if image is None:
                raise RuntimeError("Native capture returned no image")
            return self._native.frame(image)
        except PermissionError:
            raise
        except Exception:
            if started:
                self._retry_after = time.monotonic() + self.retry_delay
            raise
        finally:
            self._lock.release()


@lru_cache(maxsize=1)
def get_macos_capture() -> MacOSCapture:
    return MacOSCapture()
