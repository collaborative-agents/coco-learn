import asyncio
import time
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from sensing import sensing_server


@pytest.mark.asyncio
async def test_observer_ticker_counts_inference_time_and_skips_missed_ticks(
    monkeypatch,
):
    now = 0.0
    delays = []
    durations = iter([4, 45, 2])

    async def sleep(delay):
        nonlocal now
        delays.append(delay)
        if len(delays) == 4:
            raise asyncio.CancelledError
        now += delay

    async def observe(**kwargs):
        nonlocal now
        now += next(durations)

    clock = SimpleNamespace(time=lambda: now)
    monkeypatch.setattr(
        sensing_server,
        "asyncio",
        SimpleNamespace(
            get_running_loop=lambda: clock,
            sleep=sleep,
            CancelledError=asyncio.CancelledError,
        ),
    )
    monkeypatch.setattr(
        sensing_server,
        "screen",
        SimpleNamespace(
            get_last_active_click_time=time.time,
            _inspect=AsyncMock(return_value=("frame", "timestamp")),
        ),
    )
    processor = SimpleNamespace(_add_snapshot=Mock(), _handle_observation=observe)
    monkeypatch.setattr(sensing_server, "_get_ai_processor", lambda: processor)

    await sensing_server._observer_ticker(15)

    assert delays == [15, 11, 0, 13]
