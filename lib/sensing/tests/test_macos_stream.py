import asyncio
import sys
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from sensing import macos_stream as streams

MON = {"left": 0, "top": 0, "width": 100, "height": 80}


def test_padded_bgra_rows():
    frame = streams.StreamFrame(1, 2, 8, bytes(range(16)), 123)
    image = frame.to_image()
    assert image.getpixel((0, 0)) == (2, 1, 0)
    assert image.getpixel((0, 1)) == (10, 9, 8)


@pytest.fixture
def manager(monkeypatch):
    monkeypatch.setattr(streams, "_has_permission", lambda: True)
    manager = streams.BackgroundStreams(5)
    monkeypatch.setattr(manager, "_display", lambda key: key)

    def start(display, fps):
        assert fps == 5
        return Mock(), SimpleNamespace(
            latest=object(), failure=None, start_deadline=None
        )

    monkeypatch.setattr(streams, "_start_display", start)
    return manager


def test_reuse_pause_and_close(manager):
    first = manager.latest(MON)
    second = manager.latest(dict(MON, left=100))
    assert manager.latest(MON) is first and first is not second
    pairs = list(manager._streams.values())
    assert len(pairs) == 2
    manager.pause()
    for stream, receiver in pairs:
        stream.stopCaptureWithCompletionHandler_.assert_called_once()
        assert receiver.latest is None
    assert manager.latest(MON) is not first
    manager.close()
    manager.close()
    assert manager.latest(MON) is None


def test_denial_blocks_until_permission_changes(manager, monkeypatch):
    manager.latest(MON)
    stream, receiver = next(iter(manager._streams.values()))
    receiver.failure = PermissionError()
    for _ in range(2):
        with pytest.raises(PermissionError):
            manager.latest(MON)
    stream.stopCaptureWithCompletionHandler_.assert_called_once()
    monkeypatch.setattr(streams, "_has_permission", lambda: False)
    with pytest.raises(PermissionError):
        manager.latest(MON)
    monkeypatch.setattr(streams, "_has_permission", lambda: True)
    assert manager.latest(MON) is not None


def test_start_timeout_recovers_without_blocking_second_display(manager, monkeypatch):
    clock = Mock(return_value=10)
    monkeypatch.setattr(streams, "time", SimpleNamespace(monotonic=clock))
    manager.latest(MON)
    stream, receiver = next(iter(manager._streams.values()))
    receiver.latest = None
    receiver.start_deadline = 9
    with pytest.raises(TimeoutError):
        manager.latest(MON)
    stream.stopCaptureWithCompletionHandler_.assert_called_once()
    assert manager.latest(MON) is None
    assert manager.latest(dict(MON, left=-100)) is not None
    clock.return_value = 16
    assert manager.latest(MON) is not None


def test_enumeration_is_single_flight(monkeypatch):
    kit = Mock()
    monkeypatch.setitem(sys.modules, "ScreenCaptureKit", kit)
    request = kit.SCShareableContent.getShareableContentExcludingDesktopWindows_onScreenWindowsOnly_completionHandler_
    manager = streams.BackgroundStreams(5)
    key = streams._display_key(MON)
    assert manager._display(key) is None
    assert manager._display(key) is None
    request.assert_called_once()
    display = Mock()
    display.frame.return_value = SimpleNamespace(
        origin=SimpleNamespace(x=0, y=0), size=SimpleNamespace(width=100, height=80)
    )
    request.call_args.args[2](SimpleNamespace(displays=lambda: [display]), None)
    assert manager._display(key) is display


@pytest.mark.skipif(sys.platform != "darwin", reason="Requires CoreMedia")
def test_native_sample_copy_and_freshness():
    import CoreMedia as cm
    import Quartz as cv
    import ScreenCaptureKit as kit

    receiver = streams._receiver_class().alloc().init()
    receiver.latest = None
    receiver.failure = None
    err, pix = cv.CVPixelBufferCreate(
        None, 3, 2, cv.kCVPixelFormatType_32BGRA, {}, None
    )
    assert not err
    err, desc = cm.CMVideoFormatDescriptionCreateForImageBuffer(None, pix, None)
    assert not err

    def write(value):
        assert cv.CVPixelBufferLockBaseAddress(pix, 0) == 0
        try:
            cv.CVPixelBufferGetBaseAddress(pix).as_buffer(4).cast("B")[:] = value
        finally:
            cv.CVPixelBufferUnlockBaseAddress(pix, 0)

    def deliver(status, age=0):
        now = cm.CMClockGetTime(cm.CMClockGetHostTimeClock())
        pts = cm.CMTimeSubtract(now, cm.CMTimeMake(age, 1))
        timing = cm.CMSampleTimingInfo(cm.CMTimeMake(1, 5), pts, cm.kCMTimeInvalid)
        err, sample = cm.CMSampleBufferCreateReadyWithImageBuffer(
            None, pix, desc, timing, None
        )
        assert not err
        attachments = cm.CMSampleBufferGetSampleAttachmentsArray(sample, True)
        attachments[0][kit.SCStreamFrameInfoStatus] = status
        receiver.stream_didOutputSampleBuffer_ofType_(
            None, sample, kit.SCStreamOutputTypeScreen
        )

    write(bytes([3, 2, 1, 255]))
    deliver(kit.SCFrameStatusComplete)
    assert receiver.failure is None
    frame = receiver.latest
    write(bytes(4))
    assert frame.to_image().getpixel((0, 0)) == (1, 2, 3)
    deliver(kit.SCFrameStatusIdle)
    assert receiver.latest is frame
    assert receiver.confirmed_at >= frame.captured_at
    deliver(kit.SCFrameStatusIdle, 10)
    assert receiver.latest is None
    deliver(kit.SCFrameStatusIdle)
    assert receiver.latest is None
    deliver(kit.SCFrameStatusComplete)
    deliver(kit.SCFrameStatusComplete, 10)
    assert receiver.latest is None
    deliver(kit.SCFrameStatusComplete)
    assert receiver.latest is not None
    deliver(kit.SCFrameStatusSuspended)
    assert receiver.latest is None
    deliver(kit.SCFrameStatusStopped)
    assert isinstance(receiver.failure, RuntimeError)


def test_worker_closes_streams_on_cancellation(monkeypatch):
    from sensing import screen

    monkeypatch.setitem(
        sys.modules, "ScreenCaptureKit", SimpleNamespace(SCScreenshotManager=object())
    )
    monkeypatch.setattr(screen, "_IS_MACOS", True)
    factory = Mock()
    monkeypatch.setattr(screen, "BackgroundStreams", factory)
    worker = screen.Screen.__new__(screen.Screen)
    worker._capture_loop = AsyncMock(side_effect=asyncio.CancelledError)
    with pytest.raises(asyncio.CancelledError):
        asyncio.run(worker._worker())
    worker._capture_loop.assert_awaited_once_with(factory.return_value)
    factory.return_value.close.assert_called_once()


def fake_clock(monkeypatch, tick):
    clock = SimpleNamespace(now=100.0)

    def advance(seconds):
        clock.now += seconds
        tick()

    clock.sleep = advance
    clock.monotonic = clock.time = lambda: clock.now
    monkeypatch.setattr(streams, "time", clock)
    return clock


def test_current_waits_for_new_sample(manager, monkeypatch):
    manager.latest(MON)
    _, receiver = next(iter(manager._streams.values()))
    receiver.confirmed_at = 99
    receiver.latest = SimpleNamespace(captured_at=99)

    def update():
        receiver.latest = SimpleNamespace(captured_at=clock.now)
        receiver.confirmed_at = clock.now

    clock = fake_clock(monkeypatch, update)
    frame, ts = manager.current(MON)
    assert ts == frame.captured_at > 100
    assert manager.latest(MON) is frame


def test_silent_stream_restarts_once(manager, monkeypatch):
    manager.latest(MON)
    stream, receiver = next(iter(manager._streams.values()))
    receiver.confirmed_at = 99
    fresh = SimpleNamespace(captured_at=101)
    start = Mock(
        return_value=(
            Mock(),
            SimpleNamespace(
                latest=fresh, confirmed_at=101, failure=None, start_deadline=None
            ),
        )
    )
    monkeypatch.setattr(streams, "_start_display", start)
    fake_clock(monkeypatch, lambda: None)
    assert manager.current(MON) == (fresh, 101)
    stream.stopCaptureWithCompletionHandler_.assert_called_once()
    start.assert_called_once()


def test_unresponsive_stream_times_out_and_pause_prevents_reopening(
    manager, monkeypatch
):
    start = Mock(
        side_effect=lambda *args: (
            Mock(),
            SimpleNamespace(
                latest=object(), confirmed_at=99, failure=None, start_deadline=None
            ),
        )
    )
    monkeypatch.setattr(streams, "_start_display", start)
    fake_clock(monkeypatch, lambda: None)
    with pytest.raises(TimeoutError):
        manager.current(MON)
    assert start.call_count == 2
    manager.pause()
    with pytest.raises(TimeoutError):
        manager.current(MON)
    assert start.call_count == 2
    manager.close()
    with pytest.raises(RuntimeError):
        manager.current(MON)
