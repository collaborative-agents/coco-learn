"""Run the watchdog in disposable processes so a fallback exit is safe to test."""

import os
import subprocess
import sys

import pytest

_WORKER = """
import asyncio
import sys
import time
from pathlib import Path
from py_utils import parent_watchdog

async def serve():
    parent_watchdog._SHUTDOWN_GRACE_SECONDS = 0.5
    parent_watchdog.start_parent_watchdog()
    print("ready", flush=True)
    try:
        await asyncio.sleep(30)
    except asyncio.CancelledError:
        print("shutting down", flush=True)
        Path(sys.argv[2]).touch()
        if sys.argv[1] == "stuck":
            time.sleep(30)

asyncio.run(serve())
"""


@pytest.mark.parametrize("mode", ["normal", "stuck", "standalone"])
def test_parent_pipe_lifetime(mode, tmp_path):
    cleanup = tmp_path / "cleanup"
    env = os.environ.copy()
    env.pop("COCO_WATCH_PARENT_PIPE", None)
    if mode != "standalone":
        env["COCO_WATCH_PARENT_PIPE"] = "1"
    with subprocess.Popen(
        [sys.executable, "-c", _WORKER, mode, str(cleanup)],
        env=env,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    ) as child:
        try:
            assert child.stdout.readline().strip() == "ready"
            assert child.poll() is None
            child.stdout.close()
            child.stdin.close()
            if mode == "standalone":
                with pytest.raises(subprocess.TimeoutExpired):
                    child.wait(timeout=0.5)
            else:
                assert child.wait(timeout=5) == (1 if mode == "stuck" else 0)
                assert cleanup.exists()
        finally:
            if child.poll() is None:
                child.kill()
