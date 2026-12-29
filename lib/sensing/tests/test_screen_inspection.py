import asyncio
import subprocess
from pathlib import Path
from unittest.mock import AsyncMock, Mock

import pytest
from PIL import Image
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

    assert Screen._capture_current_frame(preferred) == ("live pixels", 123.0)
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
        Screen._capture_current_frame(None)

    capture.grab.assert_not_called()
    context.__exit__.assert_called_once()


def test_macos_capture_uses_native_process_and_preserves_pixels(monkeypatch):
    monkeypatch.setattr("sensing.screen._IS_MACOS", True)
    capture = Mock()
    paths = []

    def run(command, **kwargs):
        assert command[:5] == [
            "/usr/sbin/screencapture",
            "-x",
            "-R-100,20,100,80",
            "-t",
            "png",
        ]
        assert kwargs == {"check": True, "capture_output": True, "timeout": 3.0}
        paths.append(Path(command[-1]))
        # Physical dimensions can differ from the logical display rectangle.
        Image.new("RGB", (200, 160), (10, 20, 30)).save(command[-1])

    monkeypatch.setattr("sensing.screen.subprocess.run", run)
    frame = Screen._grab_frame(
        capture, {"left": -100, "top": 20, "width": 100, "height": 80}
    )

    assert (frame.width, frame.height) == (200, 160)
    assert frame.rgb == bytes([10, 20, 30]) * (200 * 160)
    capture.grab.assert_not_called()
    assert not paths[0].parent.exists()


@pytest.mark.parametrize(
    "failure",
    [
        subprocess.TimeoutExpired("screencapture", 3),
        subprocess.CalledProcessError(1, "screencapture"),
    ],
)
def test_failed_native_capture_cleans_up_and_next_capture_can_succeed(
    monkeypatch, failure
):
    monkeypatch.setattr("sensing.screen._IS_MACOS", True)
    paths = []

    def run(command, **kwargs):
        paths.append(Path(command[-1]))
        if len(paths) == 1:
            raise failure
        Image.new("RGB", (2, 2)).save(command[-1])

    monkeypatch.setattr("sensing.screen.subprocess.run", run)
    monitor = {"left": 0, "top": 0, "width": 2, "height": 2}

    with pytest.raises(type(failure)):
        Screen._grab_frame(Mock(), monitor)
    frame = Screen._grab_frame(Mock(), monitor)

    assert frame.rgb == bytes(12)
    assert all(not path.parent.exists() for path in paths)


def test_non_macos_capture_uses_mss(monkeypatch):
    monkeypatch.setattr("sensing.screen._IS_MACOS", False)
    capture = Mock()
    monitor = {"left": 0, "top": 0, "width": 100, "height": 80}

    assert Screen._grab_frame(capture, monitor) is capture.grab.return_value
    capture.grab.assert_called_once_with(monitor)
