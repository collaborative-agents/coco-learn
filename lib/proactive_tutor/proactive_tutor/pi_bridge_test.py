import json
import threading
import time
from types import SimpleNamespace

import pytest
from external_api.litellm_api import FunctionCall, LiteLLMMessage, ToolCall
from fastapi import FastAPI
from fastapi.testclient import TestClient
from proactive_tutor import pi_bridge


@pytest.fixture
def bridge(monkeypatch):
    monkeypatch.setenv("COCO_PI_BRIDGE_TOKEN", "secret")
    calls = []
    agent = SimpleNamespace(
        model="configured/model",
        prompt="Be helpful.",
        _tool_definitions=lambda: [
            {"type": "function", "function": {"name": "observe_screen"}}
        ],
        _execute_tool_call=lambda call: (
            calls.append(call) or {"observation": "A spreadsheet"}
        ),
    )
    tutor = SimpleNamespace(
        tutor_agent=agent,
        problem_statement="Current task",
        memory="User memory",
        conversation_history=["Earlier suggestion"],
        _chat_messages=[],
        _user_name_context_block=lambda: "User",
        _ai_tools_context_block=lambda: "<ai_tools_context>Legacy selection</ai_tools_context>",
        _curriculum_context_block=lambda: "Curriculum",
    )
    app = FastAPI()
    app.include_router(pi_bridge.create_pi_router(lambda: tutor))
    return TestClient(app), tutor, calls


def test_bridge_requires_desktop_token(bridge):
    client, _, _ = bridge
    assert client.get("/agent/context").status_code == 401
    assert (
        client.get(
            "/agent/context", headers={"Authorization": "Bearer wrong"}
        ).status_code
        == 401
    )
    response = client.get("/agent/context", headers={"Authorization": "Bearer secret"})
    assert response.json()["tools"][0]["function"]["name"] == "observe_screen"
    profile = response.json()["profile"]
    assert "ai_tools_context" not in profile
    assert "Legacy selection" not in profile
    assert "User" in profile
    assert "Curriculum" in profile


def test_bridge_uses_existing_tools_and_records_turn_for_other_coco_flows(bridge):
    client, tutor, calls = bridge
    client.headers["Authorization"] = "Bearer secret"
    response = client.post(
        "/agent/tools/execute",
        json={"name": "observe_screen", "arguments": {"focus": "error"}},
    )
    assert response.json()["observation"] == "A spreadsheet"
    assert calls == [{"name": "observe_screen", "arguments": {"focus": "error"}}]
    response = client.post("/agent/turn", json={"user_text": "Do it", "text": "Done"})
    assert response.json()["history_length"] == 3
    assert tutor._chat_messages[-1] == {"role": "assistant", "content": "Done"}


@pytest.mark.parametrize("scenario", ["everyday_support", "ai_upskilling", "student_learning"])
def test_agent_uses_one_prompt_independent_of_tutor_scenario(bridge, scenario):
    client, foreground, _ = bridge
    client.headers["Authorization"] = "Bearer secret"
    # The foreground tutor and execution sessions must expose the same complete
    # agent prompt, regardless of the prompt used by the proactive tutor.
    foreground.tutor_agent.prompt = "Legacy tutor instructions."
    foreground_prompt = client.get("/agent/context").json()["instructions"]
    response = client.post(
        "/agent/sessions/unified-prompt",
        json={"model": "configured/model", "scenario": scenario},
    )
    assert response.status_code == 200
    instructions = response.json()["instructions"]
    assert instructions == foreground_prompt == pi_bridge.AGENT_SYSTEM_PROMPT
    assert "Legacy tutor instructions." not in instructions
    assert "Tools and permissions" in instructions
    assert "AI fluency coaching" in instructions
    assert "<four_d_dimension>" in instructions
    assert "<teaching_depth>" in instructions
    assert "ai_tools_context" not in instructions


def test_completion_preserves_tools_and_streaming_while_using_configured_model(
    bridge, monkeypatch
):
    client, _, _ = bridge
    client.headers["Authorization"] = "Bearer secret"
    received = {}

    def completion(messages, **kwargs):
        received.update(kwargs)
        kwargs["on_chunk"]("Working…")
        return LiteLLMMessage(
            role="assistant",
            tool_calls=[
                ToolCall(
                    id="call-1",
                    function=FunctionCall(
                        name="write", arguments='{"path":"out.txt","content":"ok"}'
                    ),
                )
            ],
        ), {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15}

    monkeypatch.setattr(pi_bridge, "chat_completion", completion)
    tools = [
        {
            "type": "function",
            "function": {"name": "write", "parameters": {"type": "object"}},
        }
    ]
    response = client.post(
        "/agent/v1/chat/completions",
        json={
            "model": "untrusted/override",
            "messages": [{"role": "user", "content": "Do it"}],
            "tools": tools,
        },
    )
    assert response.status_code == 200
    events = [
        json.loads(line[6:])
        for line in response.text.splitlines()
        if line.startswith("data: ") and line != "data: [DONE]"
    ]
    assert received["model"] == "configured/model"
    assert received["tools"] == tools
    assert any(
        event["choices"][0]["delta"].get("content") == "Working…" for event in events
    )
    assert (
        events[-2]["choices"][0]["delta"]["tool_calls"][0]["function"]["name"]
        == "write"
    )
    assert events[-1]["choices"][0]["finish_reason"] == "tool_calls"
    assert events[-1]["usage"]["total_tokens"] == 15
    assert response.text.endswith("data: [DONE]\n\n")


def test_completion_failure_is_reported_in_stream(bridge, monkeypatch):
    client, _, _ = bridge
    client.headers["Authorization"] = "Bearer secret"

    def fail(*args, **kwargs):
        raise RuntimeError("Provider unavailable")

    monkeypatch.setattr(pi_bridge, "chat_completion", fail)
    response = client.post("/agent/v1/chat/completions", json={"messages": []})
    assert "Provider unavailable" in response.text
    assert '"error"' in response.text


@pytest.mark.parametrize("partial", ["", "Partial reply"])
def test_idle_model_ends_turn_and_next_request_can_succeed(
    bridge, monkeypatch, partial
):
    client, _, _ = bridge
    client.headers["Authorization"] = "Bearer secret"
    release = threading.Event()

    def stalled(messages, **kwargs):
        kwargs["on_chunk"](partial)
        release.wait(5)
        kwargs["on_chunk"]("late result")
        return LiteLLMMessage(role="assistant"), {}

    monkeypatch.setattr(pi_bridge, "MODEL_IDLE_SECONDS", 0.05)
    monkeypatch.setattr(pi_bridge, "chat_completion", stalled)
    with client:
        try:
            response = client.post("/agent/v1/chat/completions", json={"messages": []})
            assert "Retry your message" in response.text
            assert response.text.endswith("data: [DONE]\n\n")
            assert "late result" not in response.text
            monkeypatch.setattr(
                pi_bridge,
                "chat_completion",
                lambda *a, **kw: (LiteLLMMessage(role="assistant", content=[{"type": "text", "text": "Recovered"}]), {}),
            )
            retry = client.post("/agent/v1/chat/completions", json={"messages": []})
            assert '"finish_reason": "stop"' in retry.text
        finally:
            release.set()


def test_tool_stream_progress_extends_idle_deadline(bridge, monkeypatch):
    client, _, _ = bridge
    client.headers["Authorization"] = "Bearer secret"

    def generating_tool(messages, **kwargs):
        for _ in range(12):
            time.sleep(0.1)
            kwargs["on_stream_progress"]()
        return LiteLLMMessage(
            role="assistant",
            tool_calls=[
                ToolCall(
                    id="call-1", function=FunctionCall(name="read", arguments="{}")
                )
            ],
        ), {}

    monkeypatch.setattr(pi_bridge, "MODEL_IDLE_SECONDS", 0.5)
    monkeypatch.setattr(pi_bridge, "chat_completion", generating_tool)
    response = client.post("/agent/v1/chat/completions", json={"messages": []})
    assert '"finish_reason": "tool_calls"' in response.text
    assert '"error"' not in response.text


def test_execution_sessions_isolate_model_task_history_and_turns(bridge):
    client, foreground, _ = bridge
    client.headers["Authorization"] = "Bearer secret"
    for session_id in ("a", "b"):
        result = client.post(
            f"/agent/sessions/{session_id}",
            json={
                "model": f"model-{session_id}",
                "problem": f"task-{session_id}",
                "messages": [{"role": "user", "text": f"history-{session_id}"}],
            },
        )
        assert result.status_code == 200
        assert result.json()["model"] == f"model-{session_id}"
        assert f"task-{session_id}" in result.json()["profile"]
    client.post(
        "/agent/turn",
        headers={"X-Coco-Session": "a"},
        json={"user_text": "only A", "text": "A finished"},
    )
    a = client.get("/agent/context", headers={"X-Coco-Session": "a"}).json()
    b = client.get("/agent/context", headers={"X-Coco-Session": "b"}).json()
    assert any("A finished" in message for message in a["history"])
    assert not any("A finished" in message for message in b["history"])
    assert not any("history-a" in message for message in b["history"])
    assert foreground.conversation_history == ["Earlier suggestion"]
    assert (
        client.get("/agent/context", headers={"X-Coco-Session": "unknown"}).status_code
        == 404
    )


def test_only_foreground_execution_updates_coaching_history(bridge):
    client, foreground, _ = bridge
    client.headers["Authorization"] = "Bearer secret"
    for session_id in ("a", "b"):
        client.post(f"/agent/sessions/{session_id}", json={"model": "fake"})
    client.post("/agent/active/b")
    for session_id in ("a", "b"):
        client.post(
            "/agent/turn",
            headers={"X-Coco-Session": session_id},
            json={"user_text": session_id, "text": f"reply-{session_id}"},
        )
    assert any("reply-b" in message for message in foreground.conversation_history)
    assert not any("reply-a" in message for message in foreground.conversation_history)


def test_deepseek_agent_disables_untracked_thinking(bridge, monkeypatch):
    monkeypatch.delenv("LLM_ROUTER_URL", raising=False)
    client, tutor, _ = bridge
    tutor.tutor_agent.model = "deepseek-ai/deepseek-v4-pro"
    client.headers["Authorization"] = "Bearer secret"
    received = {}

    def completion(messages, **kwargs):
        received.update(kwargs)
        return LiteLLMMessage(role="assistant", content=[{"type": "text", "text": "I changed the scene."}]), {}

    monkeypatch.setattr(pi_bridge, "chat_completion", completion)
    client.post("/agent/v1/chat/completions", json={"messages": []})
    assert received["extra_body"] == {"thinking": {"type": "disabled"}}


def test_empty_model_turn_is_an_error_instead_of_fake_completion(bridge, monkeypatch):
    client, _, _ = bridge
    client.headers["Authorization"] = "Bearer secret"
    monkeypatch.setattr(pi_bridge, "chat_completion", lambda *a, **kw: (LiteLLMMessage(role="assistant", content=[{"type": "text", "text": "\n\n"}]), {"completion_tokens": 8192}))
    response = client.post("/agent/v1/chat/completions", json={"messages": []})
    assert '"error"' in response.text
    assert "no reply or action" in response.text


def test_completion_preserves_provider_token_limit(bridge, monkeypatch):
    client, _, _ = bridge
    client.headers["Authorization"] = "Bearer secret"
    monkeypatch.setattr(pi_bridge, "chat_completion", lambda *a, **kw: (LiteLLMMessage(role="assistant", content=[{"type": "text", "text": "An unfinished change"}], finish_reason="length"), {}))
    response = client.post("/agent/v1/chat/completions", json={"messages": []})
    assert '"finish_reason": "length"' in response.text


def test_desktop_passes_actual_game_failure_to_coach(bridge):
    client, tutor, _ = bridge
    client.headers["Authorization"] = "Bearer secret"
    response = client.post('/agent/tutorial-status', json={
        'sessionId': 'game', 'phase': 'writing',
        'failure': {'kind': 'timeout', 'detail': 'Approval wait expired', 'message': 'My check timed out.'},
    })
    assert response.status_code == 200
    assert tutor.tutorial_status['failure']['kind'] == 'timeout'


def test_router_deepseek_forwards_nim_non_thinking_mode(bridge, monkeypatch):
    client, tutor, _ = bridge
    monkeypatch.setenv('LLM_ROUTER_URL', 'https://router.example')
    tutor.tutor_agent.model='deepseek-ai/deepseek-v4-pro'
    client.headers['Authorization']='Bearer secret'
    received={}
    def completion(messages, **kwargs):
        received.update(kwargs)
        return LiteLLMMessage(role='assistant',content=[{'type':'text','text':'Ready'}]), {}
    monkeypatch.setattr(pi_bridge,'chat_completion',completion)
    client.post('/agent/v1/chat/completions',json={'messages':[]})
    assert received['extra_body']['extra_body']['chat_template_kwargs']=={'thinking':False}
    assert received['extra_body']['extra_body']['reasoning_effort']=='none'


def test_art_review_uses_configured_vision_model_not_chat_model(bridge, monkeypatch):
    client, _, _ = bridge
    client.headers['Authorization'] = 'Bearer secret'
    monkeypatch.setenv('OBSERVER_MODEL', 'configured/vision')
    seen = {}
    def completion(messages, **kwargs):
        seen.update(kwargs)
        return LiteLLMMessage(role='assistant', content='Reviewed'), {}
    monkeypatch.setattr(pi_bridge, 'chat_completion', completion)
    response = client.post('/agent/v1/chat/completions', json={'messages': [], 'purpose': 'art_review', 'model': 'untrusted/override'})
    assert response.status_code == 200
    assert seen['model'] == 'configured/vision'
    assert seen['tools'] is None
    assert client.post('/agent/v1/chat/completions', json={'messages': [], 'purpose': 'art_review', 'tools': [{'type': 'function'}]}).status_code == 400


def test_art_review_requires_configured_vision_model(bridge, monkeypatch):
    client, _, _ = bridge
    client.headers['Authorization'] = 'Bearer secret'
    monkeypatch.delenv('OBSERVER_MODEL', raising=False)
    assert client.post('/agent/v1/chat/completions', json={'messages': [], 'purpose': 'art_review'}).status_code == 503


def test_coached_reply_advances_curriculum_for_session_and_foreground(bridge):
    client, foreground, _ = bridge
    client.headers["Authorization"] = "Bearer secret"
    coached = []
    foreground._update_curriculum_state = lambda trigger, dimension: coached.append(
        (trigger, dimension)
    )
    for session_id in ("a", "b"):
        client.post(f"/agent/sessions/{session_id}", json={"model": "fake"})
    client.post("/agent/active/b")
    for session_id, dimension in (
        ("a", "delegation"),
        ("b", "Discernment"),
        ("b", "none"),
    ):
        client.post(
            "/agent/turn",
            headers={"X-Coco-Session": session_id},
            json={
                "user_text": "Help",
                "text": "Reply",
                "four_d_dimension": dimension,
                "teaching_depth": "introduce",
            },
        )
    assert coached == [("teaching_moment", "discernment")]
    a = client.post("/agent/sessions/a", json={"model": "fake"}).json()
    assert "delegation: 1" in a["profile"]
    assert "discernment: 0" in a["profile"]


def test_foreground_session_starts_from_the_coaching_curriculum(bridge):
    client, foreground, _ = bridge
    client.headers["Authorization"] = "Bearer secret"
    foreground.curriculum_state = {
        "framework_introduced": True,
        "delegation_introduced": False,
        "description_introduced": True,
        "discernment_introduced": False,
        "diligence_introduced": False,
    }
    foreground.competency_counts = {
        "delegation": 0,
        "description": 2,
        "discernment": 0,
        "diligence": 0,
    }
    foreground.intervention_count = 2
    client.post("/agent/active/a")
    profile = client.post("/agent/sessions/a", json={"model": "fake"}).json()["profile"]
    assert "description: 2" in profile
    background = client.post("/agent/sessions/b", json={"model": "fake"}).json()
    assert "description: 0" in background["profile"]
