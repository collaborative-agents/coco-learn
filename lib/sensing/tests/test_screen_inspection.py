import asyncio
import sys
from unittest.mock import AsyncMock, Mock

import pytest
from sensing.screen import Screen


def _screen(*, active_monitor=None):
    screen = Screen.__new__(Screen)
    screen._frames = {1: "stale cached pixels"}
    screen._last_active_click_monitor_idx = active_monitor
    screen._capture_current_frame = Mock(return_value=("fresh pixels", 123.0))
    screen._save_frame = AsyncMock(return_value=("/tmp/inspect.jpg", "123.00000"))
    return screen


def test_inspect_captures_fresh_pixels_instead_of_cached_frame():
    screen = _screen(active_monitor=2)

    result = asyncio.run(screen._inspect())

    assert result == ("/tmp/inspect.jpg", "123.00000")
    screen._capture_current_frame.assert_called_once_with(2)
    screen._save_frame.assert_awaited_once_with(
        "fresh pixels", 0, 0, "inspect", draw_box=False, captured_at=123.0
    )


def test_inspect_works_before_background_capture_has_started():
    screen = _screen()
    screen._frames.clear()

    assert asyncio.run(screen._inspect()) == ("/tmp/inspect.jpg", "123.00000")


@pytest.mark.parametrize("failure", [OSError("capture failed"), TimeoutError()])
def test_inspect_does_not_fall_back_to_stale_pixels_on_failure(failure, caplog):
    screen = _screen()
    screen._capture_current_frame.side_effect = failure

    assert asyncio.run(screen._inspect()) == ("", "")
    screen._save_frame.assert_not_awaited()
    assert "Fresh inspection capture failed" in caplog.text


@pytest.mark.parametrize("preferred, expected", [(2, 2), (None, 2), (99, 2)])
def test_capture_current_frame_selects_monitor_and_closes_context(
    monkeypatch, preferred, expected
):
    monitors = [
        {"left": 0, "top": 0, "width": 100, "height": 100},
        {"left": 100, "top": 0, "width": 100, "height": 100},
    ]
    capture = Mock(monitors=[{}] + monitors)
    capture.grab.return_value = "live pixels"
    context = Mock()
    context.__enter__ = Mock(return_value=capture)
    context.__exit__ = Mock(return_value=False)
    monkeypatch.setattr("sensing.screen.mss.mss", lambda: context)
    monkeypatch.setattr("sensing.screen._IS_MACOS", False)
    monkeypatch.setattr(
        "sensing.screen.mouse.Controller", lambda: Mock(position=(150, 50))
    )
    monkeypatch.setattr("sensing.screen.time.time", lambda: 123.0)

    assert Screen.__new__(Screen)._capture_current_frame(preferred) == (
        "live pixels",
        123.0,
    )
    capture.grab.assert_called_once_with(monitors[expected - 1])
    context.__exit__.assert_called_once()


def test_hotkey_captures_fresh_pixels_under_cursor():
    screen = _screen(active_monitor=2)
    screen._note_user_activity = Mock()
    screen._hotkey_dir = "/tmp/hotkey"
    screen._on_hotkey_callback = None

    asyncio.run(screen.capture_for_hotkey())

    screen._capture_current_frame.assert_called_once_with(None)
    screen._save_frame.assert_awaited_once_with(
        "fresh pixels",
        0,
        0,
        "hotkey",
        draw_box=False,
        target_dir="/tmp/hotkey",
        captured_at=123.0,
    )


def test_capture_current_frame_reports_missing_display_and_closes_context(monkeypatch):
    capture = Mock(monitors=[{}])
    context = Mock()
    context.__enter__ = Mock(return_value=capture)
    context.__exit__ = Mock(return_value=False)
    monkeypatch.setattr("sensing.screen.mss.mss", lambda: context)

    with pytest.raises(RuntimeError, match="No active display"):
        Screen.__new__(Screen)._capture_current_frame(None)

    capture.grab.assert_not_called()
    context.__exit__.assert_called_once()


def test_legacy_macos_capture_uses_self_contained_backend(monkeypatch):
    monkeypatch.setitem(sys.modules, "ScreenCaptureKit", object())
    monkeypatch.setattr("sensing.screen._IS_MACOS", True)
    backend = Mock()
    backend.grab.return_value = "fresh native pixels"
    monkeypatch.setattr("sensing.screen.get_macos_capture", lambda: backend)
    mss_capture = Mock()
    monitor = {"left": -100, "top": 0, "width": 100, "height": 80}
    assert Screen._grab_frame(mss_capture, monitor) == "fresh native pixels"
    backend.grab.assert_called_once_with(monitor)
    mss_capture.grab.assert_not_called()


def test_non_macos_capture_uses_mss(monkeypatch):
    monkeypatch.setattr("sensing.screen._IS_MACOS", False)
    capture = Mock()
    monitor = {"left": 0, "top": 0, "width": 100, "height": 80}

    assert Screen._grab_frame(capture, monitor) is capture.grab.return_value
    capture.grab.assert_called_once_with(monitor)


def test_stream_used_for_inspection_hotkey_and_after_frame(monkeypatch):
    screen = Screen.__new__(Screen)
    screen._streams = Mock()
    screen._streams.current.return_value = ("stream pixels", 123.0)
    screen._grab_frame = Mock(side_effect=AssertionError("unexpected one-shot"))
    screen._last_active_click_monitor_idx = 1
    screen._note_user_activity = Mock()
    screen._hotkey_dir = "/tmp/hotkey"
    screen._on_hotkey_callback = None
    screen._save_frame = AsyncMock(return_value=("saved", "123"))
    left = {"left": 0, "top": 0, "width": 100, "height": 100}
    right = {"left": 100, "top": 0, "width": 100, "height": 100}
    capture = Mock(monitors=[{}, left, right])
    context = Mock()
    context.__enter__ = Mock(return_value=capture)
    context.__exit__ = Mock(return_value=False)
    monkeypatch.setattr("sensing.screen.mss.mss", lambda: context)
    monkeypatch.setattr(
        "sensing.screen.mouse.Controller", lambda: Mock(position=(150, 50))
    )
    assert asyncio.run(screen._inspect()) == ("saved", "123")
    screen._streams.current.assert_called_once_with(left)
    assert asyncio.run(screen.capture_for_hotkey()) == ("saved", "123")
    screen._streams.current.assert_called_with(right)
    assert screen._acquire(capture, left) == ("stream pixels", 123.0)
    screen._streams.current.side_effect = TimeoutError()
    assert asyncio.run(screen._inspect()) == ("", "")
    screen._grab_frame.assert_not_called()
    capture.grab.assert_not_called()
