"""Tie desktop HTTP services to Electron's lifetime, including abrupt exits."""

import asyncio
import os
import threading
import time

_SHUTDOWN_GRACE_SECONDS = 5


def start_parent_watchdog() -> None:
    """Watch the launcher's private stdin pipe only for desktop launches."""
    if os.environ.pop("COCO_WATCH_PARENT_PIPE", None) != "1":
        return

    loop = asyncio.get_running_loop()
    service = asyncio.current_task()
    assert service is not None

    def watch() -> None:
        # A raw read avoids holding Python's buffered stdin lock at shutdown.
        # The parent never writes to this pipe. Only EOF or a broken pipe
        # indicates owner loss, regardless of process groups or PID reuse.
        try:
            while os.read(0, 4096):
                pass
        except OSError:
            pass

        # Electron also owned stdout and stderr. A broken pipe in a shutdown
        # log (notably Rich) can interrupt the service's finally block.
        try:
            with open(os.devnull, "wb") as sink:
                os.dup2(sink.fileno(), 1)
                os.dup2(sink.fileno(), 2)
        except OSError:
            pass

        try:
            loop.call_soon_threadsafe(service.cancel)
        except RuntimeError:
            pass  # The event loop is already closing.
        # Allow async cleanup, but don't leave capture running if shutdown
        # stalls in a native call or a non-daemon worker keeps Python alive.
        time.sleep(_SHUTDOWN_GRACE_SECONDS)
        os._exit(1)

    threading.Thread(target=watch, name="electron-watchdog", daemon=True).start()
