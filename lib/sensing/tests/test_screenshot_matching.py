from unittest.mock import patch

import pytest
from sensing.segment_processor import AiTutoringProcessor, SnapshotBuffer
from sensing.streamer import TimedAction, get_states, merge_actions


def match(directory, *events):
    endpoints, _ = merge_actions(list(events))
    return get_states(endpoints, str(directory))


def test_repeat_key_matches_endpoints_by_capture_time(tmp_path):
    key = "key_press('a')"
    first = tmp_path / f"1000.1_{key}_first.jpg"
    final = tmp_path / f"1015.1_save123_{key}_final.jpg"
    for frame in (
        first,
        final,
        tmp_path / f"999.9_{key}_final.jpg",
        tmp_path / f"1012.0_{key}_final.jpg",
        tmp_path / f"1015.5_other_{key}_final.jpg",
        tmp_path / f"invalid_{key}_final.jpg",
    ):
        frame.touch()
    assert match(tmp_path, TimedAction(key, 1000), TimedAction(key, 1015)) == [
        {"before": str(first), "after": str(final)}
    ]


def test_old_key_is_not_reused_after_idle_even_if_saved_later(tmp_path):
    key = "key_press('a')"
    old = tmp_path / f"1798664521.0_save1798673914000000000_{key}_final.jpg"
    old.touch()
    assert match(tmp_path, TimedAction(key, 1798673914)) == [
        {"before": None, "after": None}
    ]


def test_missing_time_and_repeated_click_do_not_reuse_frames(tmp_path):
    click = "click_left(1.0, 2.0)"
    before = tmp_path / f"97.2_{click}_before.jpg"
    after = tmp_path / f"100.1_save123_{click}_after.jpg"
    before.touch()
    after.touch()
    assert match(tmp_path, *(TimedAction(click, ts) for ts in (None, 100, 101))) == [
        {"before": None, "after": None},
        {"before": str(before), "after": str(after)},
        {"before": None, "after": None},
    ]


@pytest.mark.asyncio
async def test_observer_filters_old_buffer_and_labels_after_frame(tmp_path):
    processor = AiTutoringProcessor.__new__(AiTutoringProcessor)
    processor.snapshot_buffer = SnapshotBuffer()
    processor._image_num = 0
    processor.ai_tutor_output_log = None
    old = tmp_path / "expired.jpg"
    old.touch()
    processor._add_snapshot(str(old), "1798664521")
    processor._add_snapshot("current.jpg", "1798673914")
    await processor.process(
        type="snapshot",
        segments=[
            [
                {
                    "timestamp": 1798664557,
                    "time_info": {"after": 1798673875},
                    "state_str": {"after": "recent.jpg"},
                }
            ]
        ],
    )
    with patch("sensing.segment_processor.time.time", return_value=1798673915):
        prompt, paths = processor._collect_images("")
    assert paths == ["recent.jpg", "current.jpg"]
    assert "[1798673875] Screenshot 1 of 2" in prompt
    assert "[1798673914] Screenshot 2 of 2" in prompt
    assert not old.exists()
