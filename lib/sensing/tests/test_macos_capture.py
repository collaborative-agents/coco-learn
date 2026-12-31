import io
import sys
from contextlib import contextmanager
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from PIL import Image
from sensing.macos_capture import (
    CapturedFrame,
    MacOSCapture,
    _has_permission,
    _ScreenCaptureKit,
)

MONITOR = {"left": -100, "top": 20, "width": 100, "height": 80}
FRAME = CapturedFrame(200, 160, bytes([10, 20, 30]) * (200 * 160))


def native():
    return SimpleNamespace(
        start=Mock(side_effect=lambda monitor, done: done(FRAME, None)),
        frame=lambda frame: frame,
    )


def test_pool_covers_callback_registration_and_conversion_even_on_error(monkeypatch):
    events = []

    @contextmanager
    def pool():
        events.append("enter")
        try:
            yield
        finally:
            events.append("drain")

    png = io.BytesIO()
    Image.new("RGB", (1, 1), (10, 20, 30)).save(png, "PNG")
    appkit = Mock()
    bitmap = appkit.NSBitmapImageRep.alloc.return_value.initWithCGImage_.return_value
    bitmap.representationUsingType_properties_.side_effect = [png.getvalue(), None]
    monkeypatch.setitem(sys.modules, "AppKit", appkit)
    monkeypatch.setattr("sensing.macos_capture.autorelease_pool", pool)

    def start(monitor, done):
        events.append("register")
        done(object(), None)

    def convert(image):
        events.append("convert")
        return _ScreenCaptureKit.frame(image)

    capture = SimpleNamespace(start=start, frame=convert)
    backend = MacOSCapture(
        permission_check=lambda: True, native_factory=lambda: capture
    )
    frame = backend.grab(MONITOR)
    assert frame == CapturedFrame(1, 1, bytes([10, 20, 30]))
    with pytest.raises(RuntimeError, match="unusable image"):
        backend.grab(MONITOR)
    assert events == ["enter", "register", "convert", "drain"] * 2


def test_missing_permission_never_starts_native_capture_or_requests_consent():
    factory = Mock()
    backend = MacOSCapture(permission_check=lambda: False, native_factory=factory)
    for _ in range(3):
        with pytest.raises(PermissionError, match="Screen Recording"):
            backend.grab(MONITOR)
    factory.assert_not_called()


def test_permission_check_uses_only_non_prompting_api(monkeypatch):
    request = Mock(side_effect=AssertionError("Background capture must not prompt"))
    monkeypatch.setitem(
        sys.modules,
        "Quartz",
        SimpleNamespace(
            CGPreflightScreenCaptureAccess=lambda: True,
            CGRequestScreenCaptureAccess=request,
        ),
    )
    assert _has_permission() is True
    request.assert_not_called()


def test_native_backend_is_reused_and_native_resolution_is_preserved():
    capture = native()
    factory = Mock(return_value=capture)
    backend = MacOSCapture(permission_check=lambda: True, native_factory=factory)
    assert backend.grab(MONITOR) == FRAME
    assert backend.grab(MONITOR) == FRAME
    factory.assert_called_once()
    assert capture.start.call_count == 2


def test_permission_grant_is_detected_without_restart():
    granted = False
    backend = MacOSCapture(permission_check=lambda: granted, native_factory=native)
    with pytest.raises(PermissionError):
        backend.grab(MONITOR)
    granted = True
    assert backend.grab(MONITOR) == FRAME


def test_native_permission_denial_is_not_retried_until_access_changes():
    granted = True
    capture = native()
    capture.start.side_effect = lambda monitor, done: done(
        None, PermissionError("Declined")
    )
    backend = MacOSCapture(
        permission_check=lambda: granted, native_factory=lambda: capture
    )
    for _ in range(3):
        with pytest.raises(PermissionError):
            backend.grab(MONITOR)
    assert capture.start.call_count == 1
    granted = False
    with pytest.raises(PermissionError):
        backend.grab(MONITOR)
    granted = True
    capture.start.side_effect = lambda monitor, done: done(FRAME, None)
    assert backend.grab(MONITOR) == FRAME
    assert capture.start.call_count == 2


def test_timeout_does_not_launch_more_requests_or_return_late_pixels():
    capture = native()
    callbacks = []
    capture.start.side_effect = lambda monitor, done: callbacks.append(done)
    backend = MacOSCapture(
        permission_check=lambda: True,
        native_factory=lambda: capture,
        timeout=0.01,
        retry_delay=0,
    )
    with pytest.raises(TimeoutError):
        backend.grab(MONITOR)
    with pytest.raises(TimeoutError, match="Previous native capture"):
        backend.grab(MONITOR)
    assert capture.start.call_count == 1
    callbacks[0](CapturedFrame(1, 1, b"old"), None)
    capture.start.side_effect = lambda monitor, done: done(FRAME, None)
    assert backend.grab(MONITOR) == FRAME
    assert capture.start.call_count == 2


def test_failed_start_can_recover_and_backoff_does_not_extend_on_polling(monkeypatch):
    now = 100.0
    monkeypatch.setattr("sensing.macos_capture.time.monotonic", lambda: now)
    capture = native()
    capture.start.side_effect = OSError("Failed to start")
    backend = MacOSCapture(
        permission_check=lambda: True, native_factory=lambda: capture
    )
    with pytest.raises(OSError):
        backend.grab(MONITOR)
    for _ in range(3):
        now += 1
        with pytest.raises(TimeoutError, match="recovering"):
            backend.grab(MONITOR)
    capture.start.side_effect = lambda monitor, done: done(FRAME, None)
    now = 105.0
    assert backend.grab(MONITOR) == FRAME
    assert capture.start.call_count == 2


def test_native_screenshot_uses_display_rectangle_without_cli(monkeypatch):
    manager = Mock()
    kit = SimpleNamespace(SCScreenshotManager=manager, SCStreamErrorUserDeclined=-3801)
    monkeypatch.setitem(sys.modules, "ScreenCaptureKit", kit)
    complete = Mock()
    _ScreenCaptureKit().start(MONITOR, complete)
    rect, callback = manager.captureImageInRect_completionHandler_.call_args.args
    assert rect == ((-100, 20), (100, 80))
    callback("image", None)
    complete.assert_called_once_with("image", None)


def test_native_permission_error_is_recognized(monkeypatch):
    manager = Mock()
    kit = SimpleNamespace(SCScreenshotManager=manager, SCStreamErrorUserDeclined=-3801)
    monkeypatch.setitem(sys.modules, "ScreenCaptureKit", kit)
    complete = Mock()
    _ScreenCaptureKit().start(MONITOR, complete)
    callback = manager.captureImageInRect_completionHandler_.call_args.args[1]
    callback(
        None,
        SimpleNamespace(
            code=lambda: -3801, localizedDescription=lambda: "User declined"
        ),
    )
    assert isinstance(complete.call_args.args[1], PermissionError)
