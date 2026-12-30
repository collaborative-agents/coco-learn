import asyncio
import json

import pytest
from sensing.segment_processor import AiTutoringProcessor, has_support_opportunity


@pytest.fixture
def report():
    return {
        "observation": "Codex exported v13, while Canva still shows v10.",
        "user_intent": "Review the updated Canva app", "status": "progress",
        "need_support": "yes", "rationale": "The preview does not match the export.",
        "checklist": {"judgment": "Version mismatch", "execution": "none"},
        "issue": "Preview uses an older bundle", "dimensions": ["judgment"],
        "kind": "moment", "urgency": "can_wait", "horizon": "both",
        "candidate_tasks": ["Compare the uploaded bundle against the export"],
        "evidence": ["10:20 Canva shows v10 after Codex exported v13."],
        "notes": {"add": [{"kind": "todo", "text": "Verify preview", "since": "10:20"}], "resolve": []},
        "recap": "An old bundle is still open.", "applying_ai_output": "no",
    }


def processor():
    ai = AiTutoringProcessor.__new__(AiTutoringProcessor)
    ai._obs_subscribers = [asyncio.Queue()]
    ai._scenario = "ai_upskilling"
    ai._session_active = False
    ai._last_suggestion_ts = 0
    ai._last_interaction_ts = 0
    ai._reactions = {}
    return ai


@pytest.mark.parametrize("active", [False, True])
def test_complete_report_is_preserved_for_writer_during_progress(report, active):
    ai = processor()
    ai._session_active = active
    ai._broadcast_observation("snapshot", json.dumps(report), observation_id="obs", image_paths=["current.png"])
    event = ai._obs_subscribers[0].get_nowait()
    assert event["type"] == "opportunity"
    assert event["intervention_source"] == "observer"
    assert event["observer_report"] == report
    assert event["status"] == "progress"
    assert event["observation_id"] == "obs"
    assert event["image_paths"] == ["current.png"]


@pytest.mark.parametrize("patch", [{"need_support": "no"}, {"candidate_tasks": []}, {"evidence": []}])
def test_declined_or_incomplete_report_cannot_request_a_suggestion(report, patch):
    report.update(patch)
    assert not has_support_opportunity(report)
    ai = processor()
    ai._broadcast_observation("snapshot", json.dumps(report), image_paths=["current.png"])
    assert ai._obs_subscribers[0].get_nowait()["type"] == "snapshot"


@pytest.mark.parametrize("event_type,images", [("snapshot", []), ("user_prompt", ["current.png"])])
def test_no_visual_evidence_or_explicit_chat_does_not_emit_proactive_opportunity(report, event_type, images):
    ai = processor()
    ai._broadcast_observation(event_type, json.dumps(report), image_paths=images)
    assert ai._obs_subscribers[0].get_nowait()["type"] == event_type


def test_idle_capture_does_not_fabricate_struggle(report):
    report["need_support"] = "no"
    ai = processor()
    ai._broadcast_observation("pause", json.dumps(report), image_paths=["current.png"])
    assert ai._obs_subscribers[0].get_nowait()["status"] == "progress"


def test_shown_feedback_starts_quiet_period_but_publication_does_not(report, monkeypatch):
    ai = processor()
    now = 1000.0
    monkeypatch.setattr("sensing.segment_processor.time.time", lambda: now)
    def emit():
        ai._broadcast_observation("snapshot", json.dumps(report), image_paths=["current.png"])
        return ai._obs_subscribers[0].get_nowait()
    assert emit()["type"] == "opportunity"
    assert emit()["type"] == "opportunity"
    ai.record_reaction("obs", "shown")
    assert emit()["type"] == "snapshot"
    now += 120
    assert emit()["type"] == "opportunity"


@pytest.mark.asyncio
async def test_full_observer_report_reaches_writer_prompt_via_request(report, monkeypatch):
    from proactive_tutor import instant_suggestion, tutor_server
    ai = processor()
    ai._broadcast_observation("snapshot", json.dumps(report), image_paths=["current.png"])
    event = ai._obs_subscribers[0].get_nowait()
    captured = []
    class Writer:
        def __init__(self, *args, **kwargs):
            pass
        def tutor_with_metrics(self, prompt, **kwargs):
            captured.append(prompt)
            assert kwargs["image_paths"] == ["current.png"]
            return "<kind>abstain</kind>", {}
    monkeypatch.setattr(instant_suggestion, "TutorAgent", Writer)
    monkeypatch.setattr(tutor_server, "tutor", None)
    monkeypatch.setattr(tutor_server.TutorSystem, "_load_memory", lambda: "")
    req = tutor_server.InstantSuggestionRequest(**event)
    result = await tutor_server.suggestion_instant(req)
    assert result.kind == "abstain"
    block = captured[0].split("<observer_report>\n")[1].split("\n</observer_report>")[0]
    assert json.loads(block) == report
    assert "<observation>" not in captured[0]
    assert "approved_opportunity" not in captured[0]


@pytest.mark.asyncio
async def test_ai_upskilling_pause_has_only_one_suggestion_route(report):
    from unittest.mock import AsyncMock, Mock
    ai = processor()
    ai._add_snapshot = Mock()
    ai._log = Mock()
    ai._handle_observation = AsyncMock(return_value=(json.dumps(report), "prompt", {}))
    ai.broadcast_pause = Mock()
    await ai._handle_pause("current.png", "123")
    ai._handle_observation.assert_awaited_once_with(type="pause")
    ai.broadcast_pause.assert_not_called()


def test_malformed_observer_output_preserves_raw_text_without_empty_report():
    ai = processor()
    raw = 'Useful observation but malformed JSON: {"observation": "The preview is outdated"'
    ai._broadcast_observation("snapshot", raw, image_paths=["current.png"])
    event = ai._obs_subscribers[0].get_nowait()
    assert event["observation"] == raw
    assert "observer_report" not in event
    # Parsing failure must not manufacture approval to interrupt.
    assert event["type"] == "snapshot"
