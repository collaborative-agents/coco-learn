import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from sensing import segment_processor, sensing_server
from sensing.segment_processor import AiTutoringProcessor


def processor():
    return AiTutoringProcessor(
        http_client=SimpleNamespace(),
        tutor_url="http://tutor.test",
        ai_tutor_output_log="",
        observer_model="test-model",
        scenario="ai_upskilling",
    )


def remember(ai, observation_id="old"):
    report = {
        "observation": "Codex exported v13 while Canva shows v10.",
        "issue": "The preview uses an older bundle",
        "user_intent": "Review the updated app",
    }
    ai._observation_history.append(
        {"ts": 1, "obs": json.dumps(report), "observation_id": observation_id}
    )
    ai.record_reaction(
        observation_id, "shown", text="Check the bundle version before previewing."
    )
    ai.record_reaction(observation_id, "dismiss", text=json.dumps(report))


@pytest.mark.asyncio
async def test_live_prompt_keeps_dismissal_after_original_observation_ages_out(
    monkeypatch,
):
    now = 100000.0
    monkeypatch.setattr(segment_processor.time, "time", lambda: now)
    ai = processor()
    remember(ai)
    now += 3600
    for i in range(30):
        ai._observation_history.append(
            {"ts": 2, "obs": "New unrelated work", "observation_id": str(i)}
        )
    assert "older bundle" not in ai._recent_observations_block()
    # Legacy reconfiguration can trim observations; it must not erase feedback.
    await ai.configure_session(preserve_tutor_context=True)
    ai._build_context_prompt = AsyncMock(return_value="memory")
    ai._collect_images = lambda text: (text, [])
    prompts = []

    def observe(text, *args, **kwargs):
        prompts.append(text)
        return '{"status":"progress","need_support":"no"}', {}

    monkeypatch.setattr(segment_processor, "_observe", observe)
    await ai._handle_observation(type="snapshot")
    prompt = prompts[0]
    assert "<shown_suggestions>" in prompt
    assert '"outcome": "dismiss"' in prompt
    assert "Check the bundle version before previewing." in prompt
    assert "The preview uses an older bundle" in prompt
    assert "conversation_history" not in prompt


def test_only_confirmed_deliveries_enter_longer_history():
    ai = processor()
    ai.record_reaction("not-shown", "abstain", text="No useful suggestion")
    ai.record_reaction("user-request", "need_help")
    assert ai._shown_suggestions_block() == ""


@pytest.mark.parametrize("reaction", ["dismiss", "thumbs_down", "engage"])
def test_late_shown_and_abstain_feedback_cannot_erase_explicit_reaction(reaction):
    ai = processor()
    ai.record_reaction("id", reaction, text='{"issue":"Check the source"}')
    ai.record_reaction("id", "shown", text="Verify the quoted figure.")
    ai.record_reaction("id", "abstain")
    assert ai._reactions["id"] == reaction
    entry = ai._shown_suggestions["id"]
    assert entry["outcome"] == reaction
    assert entry["suggestion"] == "Verify the quoted figure."
    assert entry["issue"] == "Check the source"


def test_history_is_bounded_by_count_and_age(monkeypatch):
    now = 100000.0
    monkeypatch.setattr(segment_processor.time, "time", lambda: now)
    ai = processor()
    for i in range(55):
        ai.record_reaction(str(i), "shown", text="Check the source.")
    assert len(ai._shown_suggestions) == 50
    assert "0" not in ai._shown_suggestions
    assert "54" in ai._shown_suggestions
    now += 24 * 60 * 60 + 1
    assert ai._shown_suggestions_block() == ""
    assert not ai._shown_suggestions


@pytest.mark.asyncio
async def test_feedback_endpoint_preserves_actual_displayed_suggestion(monkeypatch):
    ai = processor()
    monkeypatch.setattr(sensing_server, "_get_ai_processor", lambda: ai)
    await sensing_server.record_feedback(
        sensing_server.FeedbackRequest(
            kind="shown",
            observation_id="id",
            text="Compare the quoted rate with the supplied table.",
        )
    )
    await sensing_server.record_feedback(
        sensing_server.FeedbackRequest(
            kind="dismiss",
            observation_id="id",
            text='{"observation":"A product table is open"}',
        )
    )
    entry = ai._shown_suggestions["id"]
    assert entry["suggestion"] == "Compare the quoted rate with the supplied table."
    assert entry["outcome"] == "dismiss"
