import json
import time
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from sensing import sensing_server
from sensing.progress_detector import (
    ObservationContext,
    ProgressDetector,
    ProgressJudgment,
)


@pytest.fixture
def opportunity(tmp_path):
    observation = json.dumps({
        "observation": "Codex exported v13, while Canva still shows v10.",
        "user_intent": "Review the updated Canva app",
        "need_support": "yes",
        "status": "progress",
    })
    response = SimpleNamespace(
        raise_for_status=lambda: None,
        json=lambda: {
            "problem_statement": "An old Coco task",
            "conversation_history": ["Old unrelated conversation"],
            "curriculum_state": {"framework_introduced": False},
            "competency_counts": {"discernment": 3},
        },
    )
    ai = SimpleNamespace(
        _observer_model="test-model", _session_active=False, _recorder=None,
        _http_client=SimpleNamespace(get=AsyncMock(return_value=response)),
        tutor_url="http://tutor.test", recent_observations=lambda n: [],
        _add_snapshot=Mock(),
        _handle_observation=AsyncMock(return_value=(observation, "prompt", {"total_tokens": 10})),
        _last_observation_id="current-observation", _last_observation_image_paths=["current.png"],
        _broadcast_observation=Mock(), broadcast_pause=Mock(),
    )
    screen = SimpleNamespace(
        is_sensing_paused=lambda: False,
        _inspect=AsyncMock(return_value=("current.png", "123")),
    )
    detector = ProgressDetector(ai, screen, None, log_path=str(tmp_path / "judge.jsonl"), scenario="ai_upskilling")
    judgment = ProgressJudgment(
        making_progress=True, should_intervene=True, trigger_type="teaching_moment",
        evidence="Canva shows v10 after Codex exported v13.",
        opportunity_action="Compare Canva's bundle version with the latest export.",
        teaching_depth="deepen",
    )
    return detector, ai, screen, judgment, observation


@pytest.mark.asyncio
@pytest.mark.parametrize("session_active", [False, True])
@pytest.mark.parametrize("introduced", [False, True])
async def test_current_opportunity_needs_neither_session_nor_framework(opportunity, session_active, introduced):
    detector, ai, _, judgment, observation = opportunity
    ai._session_active = session_active
    captured = []

    async def context():
        return "An old Coco task", [], {
            f"{skill}_introduced": introduced
            for skill in ("framework", "delegation", "description", "discernment", "diligence")
        }, {"discernment": 3}

    detector._get_context = context

    def decide(prompt):
        captured.append(prompt)
        # Another snapshot can finish while the Judge is deciding. Delivery
        # must keep the original evidence and id, not these mutable fields.
        ai._last_observation_id = "later-observation"
        ai._last_observation_image_paths = ["later.png"]
        return judgment

    detector._run_judge = decide
    await detector._tick()
    assert "<problem_statement>\nReview the updated Canva app" in captured[0]
    assert "An old Coco task" not in captured[0]
    ai._handle_observation.assert_awaited_once_with(type="progress_check", image_path="current.png", timestamp="123")
    ai._broadcast_observation.assert_called_once()
    args, kwargs = ai._broadcast_observation.call_args
    assert args[0] == "opportunity"
    assert observation in args[1]
    assert "idle" not in args[1]
    assert kwargs["observation_id"] == "current-observation"
    assert kwargs["image_paths"] == ["current.png"]
    assert kwargs["opportunity_action"] == judgment.opportunity_action
    assert kwargs["intervention_source"] == "judge"


@pytest.mark.asyncio
async def test_ambient_context_ignores_old_conversation(opportunity):
    detector, _, _, _, _ = opportunity
    problem, conversation, curriculum, counts = await detector._get_context()
    assert problem == "" and conversation == []
    assert curriculum == {"framework_introduced": False}
    assert counts == {"discernment": 3}


@pytest.mark.asyncio
async def test_no_fresh_capture_means_no_opportunity(opportunity):
    detector, ai, screen, _, _ = opportunity
    screen._inspect.return_value = ("", "")
    detector._run_judge = Mock(side_effect=AssertionError("No fresh evidence"))
    await detector._tick()
    detector._run_judge.assert_not_called()
    ai._broadcast_observation.assert_not_called()


@pytest.mark.asyncio
async def test_observation_without_visual_evidence_does_not_reach_judge(opportunity):
    detector, ai, _, _, _ = opportunity
    ai._last_observation_image_paths = []
    detector._run_judge = Mock(side_effect=AssertionError("No attached fresh frame"))
    await detector._tick()
    detector._run_judge.assert_not_called()
    ai._broadcast_observation.assert_not_called()


@pytest.mark.asyncio
@pytest.mark.parametrize("missing", ["action", "evidence", "context", "framework_only"])
async def test_generic_or_incomplete_approval_does_not_fire(opportunity, missing):
    detector, ai, _, judgment, observation = opportunity
    context = ObservationContext(observation, "prompt", "obs", ("current.png",), None)
    if missing == "action":
        judgment.opportunity_action = ""
    elif missing == "evidence":
        judgment.evidence = ""
    elif missing == "context":
        context = None
    else:
        judgment.trigger_type = "framework_introduction"
    await detector._apply_judgment(time.time(), judgment, "", None, observation_context=context)
    ai._broadcast_observation.assert_not_called()


@pytest.mark.asyncio
async def test_new_chat_activity_invalidates_pending_opportunity(opportunity):
    detector, ai, _, judgment, observation = opportunity
    started = time.time() - 1
    context = ObservationContext(observation, "prompt", "obs", ("current.png",), None)
    detector.note_interaction("user_message")
    await detector._apply_judgment(started, judgment, "", None, observation_context=context)
    ai._broadcast_observation.assert_not_called()


def test_opportunity_action_survives_parsing():
    judgment = ProgressJudgment.from_llm_output(json.dumps({
        "making_progress": True, "should_intervene": True,
        "evidence": "The uploaded version is older.",
        "opportunity_action": "  Check the exported bundle version.  ",
    }))
    assert judgment.opportunity_action == "Check the exported bundle version."
    assert judgment.making_progress is True


@pytest.mark.asyncio
async def test_judge_can_start_without_a_chat_registration(monkeypatch):
    detector = SimpleNamespace(start=AsyncMock())
    monkeypatch.setattr(sensing_server, "_judge_enabled", True)
    monkeypatch.setattr(sensing_server, "progress_detector", None)
    monkeypatch.setattr(sensing_server, "streamer", object())
    monkeypatch.setattr(sensing_server, "screen", object())
    monkeypatch.setattr(sensing_server, "_get_ai_processor", lambda: object())
    monkeypatch.setattr(sensing_server, "ProgressDetector", lambda **kwargs: detector)
    await sensing_server._start_progress_detector(
        sensing_server.SessionConfigRequest(node_uuid="ambient", scenario="ai_upskilling")
    )
    detector.start.assert_awaited_once()


@pytest.mark.asyncio
@pytest.mark.parametrize("scenario", ["ai_upskilling", "everyday_support"])
async def test_session_end_keeps_only_ai_upskilling_judge_running(monkeypatch, scenario):
    detector = SimpleNamespace(stop=AsyncMock(), note_interaction=Mock())
    ai = SimpleNamespace(_scenario=scenario, set_session_active=Mock())
    monkeypatch.setattr(sensing_server, "progress_detector", detector)
    monkeypatch.setattr(sensing_server, "_get_ai_processor", lambda: ai)
    monkeypatch.setattr(sensing_server, "streamer", SimpleNamespace(get_total_stored_actions=AsyncMock(return_value=0)))
    monkeypatch.setattr(sensing_server, "_active_session_id", "old-session")
    monkeypatch.setattr(sensing_server, "_active_session_scenario", scenario)
    await sensing_server.end_session()
    ai.set_session_active.assert_called_once_with(False)
    if scenario == "ai_upskilling":
        detector.stop.assert_not_awaited()
        detector.note_interaction.assert_called_once_with("session_ended")
        assert sensing_server.progress_detector is detector
    else:
        detector.stop.assert_awaited_once()
        assert sensing_server.progress_detector is None
