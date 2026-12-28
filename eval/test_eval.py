import json
from types import SimpleNamespace

import pytest

from .__main__ import load_predictions, options, run
from .replay import SECOND, Video, activities, foreground, reference


def test_foreground_boundaries(tmp_path):
    pytest.importorskip("zstandard")
    rows = [
        {"status": "observed", "monotonic_elapsed_seconds": i, "focused": {"title": s}}
        for i, s in enumerate(["a", "hidden", "b", "future"])
    ]
    (tmp_path / "foreground_timeline.jsonl").write_text(
        "".join(json.dumps(r) + "\n" for r in rows)
    )
    samples = list(foreground(tmp_path, [(SECOND, 2 * SECOND)]))
    windows = [
        {
            "window_id": "w",
            "start_ns": 2 * SECOND,
            "end_ns": 3 * SECOND,
            "issue": "private",
        }
    ]
    (event,) = activities("p", "day-2", 86400000, windows, samples)
    assert event["id"] == "p/day-2/w" and event["at_ms"] == 3000
    assert samples[1][1]["title"] is None
    assert "private" not in str(event) and "future" not in str(event)
    assert event["payload"]["activity"]["foreground_changes"] == [
        {"at_ns": 2 * SECOND, "app": None, "window_id": None, "title": "b"}
    ]


def test_review():
    row = {"window_id": "w", "urgency": "can_wait"}
    review = {
        "worth_raising": "yes",
        "done": True,
        "tasks": ["kept", "removed"],
        "tasks_no": ["removed"],
        "tasks_own": "new",
        "dimensions": {"execution": "no", "attention": "yes"},
        "dimensions_added": ["learning"],
        "horizon": {"lasting": "yes"},
        "urgency_choice": "now",
        "same_raising_as": "earlier",
    }
    ref = reference(row, {"w": review})
    assert (ref["tasks"], ref["dimensions"], ref["root"], ref["urgency"]) == (
        ["kept", "new"],
        ["attention", "learning"],
        "earlier",
        "now",
    )
    review.update(tasks=[], tasks_own="")
    assert reference(row, {"w": review})["tasks"] == []
    review.update(worth_raising="no")
    assert reference(row, {"w": review})["decision"] == "rejected"
    assert reference(row, {})["decision"] == "unmarked"


@pytest.fixture
def recording(tmp_path):
    pa = pytest.importorskip("pyarrow")
    pq = pytest.importorskip("pyarrow.parquet")
    zstd = pytest.importorskip("zstandard")
    ff = pytest.importorskip("imageio_ffmpeg")
    subject = tmp_path / "person"
    subject.mkdir()
    entry = {
        "day": 1,
        "date": "2026-01-01",
        "session_id": "s",
        "human_annotations": "review",
        "recording": "video.mp4",
        "workflow": "workflows",
        "proactive_support_steps": "steps",
    }
    (subject / "index.json").write_text(json.dumps({"days": [entry]}))
    (subject / "review").write_text(json.dumps({"session": "s", "windows": {}}))
    (subject / "workflows").write_text(
        json.dumps({"workflows": {"wf": {"goal": "Private reference"}}})
    )
    rows = [
        {
            "window_id": f"w{i}",
            "start_ns": i * SECOND,
            "end_ns": (i + 1) * SECOND,
            "session_id": "s",
            "workflow_id": "wf",
            "final_need_support": "no",
            "llm": {"observation": "Private reference"},
            "withheld": i == 1,
        }
        for i in range(3)
    ]
    (subject / "steps").write_text(
        "".join(json.dumps(w) + "\n" for w in reversed(rows))
    )
    (subject / "foreground_timeline.jsonl.zst").write_bytes(
        zstd.ZstdCompressor().compress(
            b'{"monotonic_elapsed_seconds":0,"status":"observed","focused":{"app":"Editor"}}\n'
        )
    )
    writer = ff.write_frames(str(subject / "video.mp4"), (32, 32), fps=5)
    writer.send(None)
    for b in [0, 255, 0, 255, 0] * 3:
        writer.send(bytes([b]) * 32 * 32 * 3)
    writer.close()
    times = [i * SECOND // 5 for i in range(15)]
    pq.write_table(
        pa.table(
            {
                "frame_index": list(range(15)),
                "pts_ns": times,
                "valid": [i != 2 for i in range(15)],
                "session_time_lower_ns": [x - 1 for x in times],
                "session_time_upper_ns": [x + SECOND // 5 for x in times],
                "session_time_estimate_ns": times,
            }
        ),
        subject / "video_frames.parquet",
    )
    return ["--data", str(tmp_path), "--persona", "person", "--day", "day-1"]


def test_screens(tmp_path, recording):
    video = Video(tmp_path / "person/video.mp4")
    # Frame 0 straddles the start, 2 is invalid, 4 touches the end.
    assert [s["frame_index"] for s in video.screens(0, SECOND)] == [1]
    assert video.screens(0, 1) == []
    assert [s["frame_index"] for s in video.screens(SECOND, 2 * SECOND)] == [6, 7, 8]


def test_model_replay(recording, tmp_path, monkeypatch):
    monkeypatch.setenv("LITELLM_LOCAL_MODEL_COST_MAP", "True")
    from proactive_tutor.agents import tutor
    from sensing import segment_processor

    requests = []
    responses = iter(
        [
            '{"status":"progress","need_support":"yes","issue":"First issue","urgency":"can_wait"}',
            '{"should_intervene":true,"trigger_type":"teaching_moment","evidence":"Test"}',
            "<kind>content</kind><title>Inspect draft</title><body>Check names</body><four_d_dimension>discernment</four_d_dimension><teaching_depth>introduce</teaching_depth>",
            '{"status":"stuck","need_support":"no"}',
            '{"should_intervene":true}',
            "<kind>abstain</kind>",
        ]
    )

    def complete(messages, **kwargs):
        assert not kwargs.get("tools")
        requests.append(json.dumps(messages))
        return SimpleNamespace(content=[SimpleNamespace(text=next(responses))]), {}

    monkeypatch.setattr(segment_processor, "chat_completion", complete)
    monkeypatch.setattr(tutor, "chat_completion", complete)
    out = tmp_path / "out"
    path = run(
        options(
            [*recording, "--model", "test", "--judge-seconds", "0", "--out", str(out)]
        )
    )
    assert len(requests) == 6
    assert all("Private reference" not in req for req in requests)
    assert "image/jpeg" in requests[0] and "image/jpeg" not in requests[1]
    assert "First issue" in requests[3] and "Check names" in requests[3]
    saved = load_predictions(out / "decisions.jsonl")
    assert list(saved) == ["person/day-1/w0", "person/day-1/w2"]
    reply, trace = saved["person/day-1/w0"]
    assert reply["support"] == [{"tasks": ["Check names"], "urgency": "can_wait"}]
    assert trace["suggestion"]["fourDDimension"] == "discernment"
    assert not saved["person/day-1/w2"][0]["support"]
    assert "Writer abstained" in path.read_text()
    other = run(
        options(
            [
                *recording,
                "--predictions",
                str(out / "decisions.jsonl"),
                "--out",
                str(tmp_path / "saved"),
            ]
        )
    )
    assert "Check names" in other.read_text()


def test_saved_slice(recording, tmp_path):
    predictions = tmp_path / "saved.jsonl"
    predictions.write_text(
        json.dumps(
            {
                "type": "prediction",
                "trigger_id": "person/day-1/w0",
                "support": [{"tasks": ["</script><img>"], "urgency": "now"}],
            }
        )
    )
    args = options(
        [*recording, "--predictions", str(predictions), "--out", str(tmp_path / "out")]
    )
    with pytest.raises(ValueError, match="Missing prediction"):
        run(args)
    page = (args.out / "report.html").read_text()
    assert "Incomplete run" in page and "</script><img>" not in page
    assert r"\u003c/script>" in page
    args.out, args.count = tmp_path / "slice", 1
    assert "Incomplete run" not in run(args).read_text()
    args.out, args.count = tmp_path / "invalid", 4
    with pytest.raises(ValueError, match="Invalid window"):
        run(args)


def test_judge_clock_and_everyday_policy(monkeypatch):
    monkeypatch.setenv("LITELLM_LOCAL_MODEL_COST_MAP", "True")
    from sensing import segment_processor

    from .pipeline import Coco

    calls = []

    def observe(*args, system_prompt, **kwargs):
        calls.append(system_prompt)
        if "You are a JUDGE" in system_prompt:
            return '{"should_intervene":false}', {}
        return '{"status":"progress","need_support":"yes"}', {}

    monkeypatch.setattr(segment_processor, "_observe", observe)
    windows = [
        {
            "window_id": str(i),
            "start_ns": i * 60 * SECOND,
            "end_ns": (i + 1) * 60 * SECOND,
        }
        for i in range(2)
    ]
    events = list(activities("p", "day-1", 0, windows, []))
    agent = Coco("test", None, "ai_upskilling", 120, [])
    assert agent.handle(events[0])[1]["outcome"] == "Waiting for judge interval"
    assert agent.handle(events[1])[1]["outcome"] == "Judge declined"
    assert len(calls) == 3
    everyday = Coco("test", None, "everyday_support", 0, [])
    assert everyday.handle(events[0])[1]["outcome"] == "No actionable status"
    assert len(calls) == 4


def test_malformed_output_is_not_a_quiet_prediction(monkeypatch):
    monkeypatch.setenv("LITELLM_LOCAL_MODEL_COST_MAP", "True")
    from sensing import segment_processor

    from .pipeline import Coco

    monkeypatch.setattr(segment_processor, "_observe", lambda *a, **kw: ("bad", {}))
    agent = Coco("test", None, "ai_upskilling", 0, [])
    windows = [{"window_id": "w", "start_ns": 0, "end_ns": SECOND}]
    reply, trace = agent.handle(next(activities("p", "day-1", 0, windows, [])))
    assert reply["output_failure"]["kind"] == "invalid_output"
    assert trace["invalid_output"]["stage"] == "observer"
    assert not agent.history
