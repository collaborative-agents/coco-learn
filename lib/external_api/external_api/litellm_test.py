"""
`uv run pytest lib/external_api/external_api/litellm_test.py`
"""

from types import SimpleNamespace

import httpx
import pytest
from external_api import litellm_api
from external_api.litellm_api import (
    ImageURL,
    ImageURLContent,
    LiteLLMMessage,
    TextContent,
    get_litellm_completion,
)
from openai import OpenAI


@pytest.mark.parametrize("variant", ["sol", "terra", "luna"])
@pytest.mark.parametrize("router", [False, True])
def test_gpt5_alias_tool_calls_pass_real_litellm_validation(
    monkeypatch, variant, router
):
    """Exercise LiteLLM's parameter checks and OpenAI serialization without network IO."""
    captured = []

    def respond(request):
        import json

        captured.append(json.loads(request.content))
        return httpx.Response(
            200,
            json={
                "id": "chat-test",
                "object": "chat.completion",
                "created": 1,
                "model": f"gpt-5.6-{variant}",
                "choices": [
                    {
                        "index": 0,
                        "finish_reason": "tool_calls",
                        "message": {
                            "role": "assistant",
                            "content": None,
                            "tool_calls": [
                                {
                                    "id": "call-1",
                                    "type": "function",
                                    "function": {
                                        "name": "read",
                                        "arguments": '{"path":"README.md"}',
                                    },
                                }
                            ],
                        },
                    }
                ],
                "usage": {
                    "prompt_tokens": 8,
                    "completion_tokens": 4,
                    "total_tokens": 12,
                },
            },
        )

    monkeypatch.delenv("LLM_ROUTER_URL", raising=False)
    monkeypatch.delenv("LLM_ROUTER_API_KEY", raising=False)
    if router:
        monkeypatch.setenv("LLM_ROUTER_URL", "https://router.example.test")
        monkeypatch.setenv("LLM_ROUTER_API_KEY", "test-key")
    completion = litellm_api.completion
    with httpx.Client(transport=httpx.MockTransport(respond)) as http_client:
        client = OpenAI(
            api_key="test-key",
            base_url="https://provider.example.test/v1",
            http_client=http_client,
        )
        monkeypatch.setattr(
            litellm_api,
            "completion",
            lambda **kwargs: completion(client=client, **kwargs),
        )
        tools = [
            {
                "type": "function",
                "function": {
                    "name": "read",
                    "parameters": {
                        "type": "object",
                        "properties": {"path": {"type": "string"}},
                    },
                },
            }
        ]
        output, _ = get_litellm_completion(
            [{"role": "user", "content": "Read README.md"}],
            model=f"openai/gpt-5.6-{variant}",
            tools=tools,
            tool_choice="auto",
        )

    assert len(captured) == 1
    assert "tool_choice" not in captured[0]
    assert captured[0]["tools"] == tools
    assert output.tool_calls[0].function.name == "read"
    assert output.tool_calls[0].function.arguments == '{"path":"README.md"}'


@pytest.mark.parametrize(
    "model,choice",
    [
        ("openai/gpt-5.6-sol", "none"),
        ("openai/gpt-5.6-sol", "required"),
        ("openai/gpt-5.6-sol", {"type": "function", "function": {"name": "read"}}),
        ("anthropic/claude-sonnet-4-6", "auto"),
    ],
)
def test_preserves_explicit_tool_choice_and_other_providers(monkeypatch, model, choice):
    captured = {}

    def complete(**kwargs):
        captured.update(kwargs)
        return {"choices": [{"message": {"content": "OK"}}], "usage": {}}

    monkeypatch.setattr(litellm_api, "completion", complete)
    get_litellm_completion([], model=model, tool_choice=choice)
    assert captured["tool_choice"] == choice


def test_text_only_query(monkeypatch):
    """Test a text completion without contacting a real provider."""
    captured: dict = {}

    def fake_completion(**kwargs):
        captured.update(kwargs)
        return {
            "choices": [{"message": {"content": "Paris"}}],
            "usage": {"prompt_tokens": 8, "completion_tokens": 1},
        }

    monkeypatch.setattr(litellm_api, "completion", fake_completion)
    messages = [
        LiteLLMMessage(
            role="user",
            content=[TextContent(text="What's the capital of France?")],
        )
    ]

    output, usage = get_litellm_completion(messages, model="test/model")

    assert isinstance(output, LiteLLMMessage)
    assert output.role == "assistant"
    assert output.content[0].text == "Paris"
    assert usage["prompt_tokens"] == 8
    assert usage["completion_tokens"] == 1
    assert captured["model"] == "test/model"
    assert captured["messages"] == [
        {
            "role": "user",
            "content": [{"type": "text", "text": "What's the capital of France?"}],
        }
    ]


def test_gemini_3_omits_deprecated_sampling_parameters(monkeypatch):
    captured: dict = {}

    def fake_completion(**kwargs):
        captured.update(kwargs)
        return {
            "choices": [{"message": {"content": "OK"}}],
            "usage": {"prompt_tokens": 1, "completion_tokens": 1},
        }

    monkeypatch.setattr(litellm_api, "completion", fake_completion)
    get_litellm_completion(
        [{"role": "user", "content": "Hello"}],
        model="gemini/gemini-3-flash-preview",
        temperature=0.2,
        top_p=0.8,
    )

    assert "temperature" not in captured
    assert "top_p" not in captured


def test_image_query(monkeypatch):
    """Test image message serialization without downloading or inference."""
    captured: dict = {}

    def fake_completion(**kwargs):
        captured.update(kwargs)
        return {
            "choices": [{"message": {"content": "A dog"}}],
            "usage": {"prompt_tokens": 12, "completion_tokens": 2},
        }

    monkeypatch.setattr(litellm_api, "completion", fake_completion)
    messages = [
        LiteLLMMessage(
            role="user",
            content=[
                TextContent(text="Describe this image"),
                ImageURLContent(
                    image_url=ImageURL(
                        url="https://images.dog.ceo/breeds/sheepdog-indian/Himalayan_Sheepdog.jpg"
                    ),
                ),
            ],
        )
    ]

    output, _ = get_litellm_completion(messages, model="test/model")

    assert output.content[0].text == "A dog"
    assert captured["messages"][0]["content"][1] == {
        "type": "image_url",
        "image_url": {
            "url": "https://images.dog.ceo/breeds/sheepdog-indian/Himalayan_Sheepdog.jpg"
        },
    }


def test_streaming_completion_collects_chunks_and_usage(monkeypatch) -> None:
    captured: dict = {}

    def fake_completion(**kwargs):
        captured.update(kwargs)
        return iter(
            [
                SimpleNamespace(
                    choices=[SimpleNamespace(delta=SimpleNamespace(content="Hello "))],
                    usage=None,
                ),
                SimpleNamespace(
                    choices=[SimpleNamespace(delta=SimpleNamespace(content="world"))],
                    usage=SimpleNamespace(
                        prompt_tokens=7,
                        completion_tokens=2,
                    ),
                ),
            ]
        )

    monkeypatch.setattr(litellm_api, "completion", fake_completion)
    chunks: list[str] = []
    progress = []

    output, usage = get_litellm_completion(
        [{"role": "user", "content": "Say hello"}],
        model="test/model",
        stream=True,
        on_chunk=chunks.append,
        on_stream_progress=lambda: progress.append(True),
        stream_read_timeout=90,
    )

    assert len(progress) == 2
    assert captured["timeout"] == 90
    assert output.content[0].text == "Hello world"
    assert chunks == ["Hello ", "world"]
    assert usage["prompt_tokens"] == 7
    assert usage["completion_tokens"] == 2
    assert captured["stream"] is True
    assert captured["stream_options"] == {"include_usage": True}


def test_router_configuration_preserves_multimodal_payload(monkeypatch) -> None:
    captured: dict = {}

    def fake_completion(**kwargs):
        captured.update(kwargs)
        return {
            "choices": [{"message": {"content": "BLUE 472"}}],
            "usage": {"prompt_tokens": 10, "completion_tokens": 2},
        }

    monkeypatch.setattr(litellm_api, "completion", fake_completion)
    monkeypatch.setenv("LLM_ROUTER_URL", "https://router.example.test")
    monkeypatch.setenv("LLM_ROUTER_API_KEY", "router-test-key")
    image = "data:image/png;base64,AAAA"

    get_litellm_completion(
        [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": "Read the image"},
                    {"type": "image_url", "image_url": {"url": image}},
                ],
            }
        ],
        model="gemini/gemini-2.5-pro",
    )

    assert captured["model"] == "gemini/gemini-2.5-pro"
    assert captured["api_base"] == "https://router.example.test/v1"
    assert captured["api_key"] == "router-test-key"
    assert captured["custom_llm_provider"] == "openai"
    assert captured["messages"][0]["content"][1]["image_url"]["url"] == image


def test_router_configuration_requires_router_key(monkeypatch) -> None:
    monkeypatch.setenv("LLM_ROUTER_URL", "https://router.example.test")
    monkeypatch.delenv("LLM_ROUTER_API_KEY", raising=False)

    try:
        get_litellm_completion(
            [{"role": "user", "content": "Hello"}],
            model="gemini/gemini-2.5-pro",
        )
    except RuntimeError as error:
        assert "LLM_ROUTER_API_KEY" in str(error)
    else:
        raise AssertionError("Expected a missing router key error")


def test_deepseek_router_ids_and_direct_provider_namespace(monkeypatch):
    captured: dict = {}

    def fake_completion(**kwargs):
        captured.update(kwargs)
        return {
            "choices": [{"message": {"content": "Hello"}}],
            "usage": {"prompt_tokens": 3, "completion_tokens": 1},
        }

    monkeypatch.setattr(litellm_api, "completion", fake_completion)
    monkeypatch.delenv("LLM_ROUTER_URL", raising=False)
    for model in ["deepseek-v4-pro", "deepseek-v4.1-flash-1017"]:
        get_litellm_completion(
            [{"role": "user", "content": "Hello"}], model=f"deepseek-ai/{model}"
        )
        assert captured["model"] == f"deepseek/{model}"
    monkeypatch.setenv("LLM_ROUTER_URL", "https://router.example.test")
    monkeypatch.setenv("LLM_ROUTER_API_KEY", "test-key")
    get_litellm_completion(
        [{"role": "user", "content": "Hello"}], model="deepseek-ai/deepseek-v4-pro"
    )
    assert captured["model"] == "deepseek-ai/deepseek-v4-pro"
    assert captured["custom_llm_provider"] == "openai"


def test_stream_preserves_provider_token_limit_without_sending_metadata_as_history(
    monkeypatch,
):
    chunks = [
        SimpleNamespace(
            choices=[
                SimpleNamespace(
                    delta=SimpleNamespace(content="Partial", tool_calls=[]),
                    finish_reason=None,
                )
            ],
            usage=None,
        ),
        SimpleNamespace(
            choices=[
                SimpleNamespace(
                    delta=SimpleNamespace(content=None, tool_calls=[]),
                    finish_reason="length",
                )
            ],
            usage=None,
        ),
    ]
    monkeypatch.setattr(litellm_api, "completion", lambda **kw: iter(chunks))
    output, _ = get_litellm_completion([], model="test/model", stream=True)
    assert output.finish_reason == "length"
    assert "finish_reason" not in output.model_dump()


def test_reasoning_and_tool_deltas_count_as_stream_progress(monkeypatch):
    deltas = [
        SimpleNamespace(reasoning_content="Planning"),
        SimpleNamespace(
            tool_calls=[
                SimpleNamespace(
                    index=0,
                    id="call-1",
                    function=SimpleNamespace(name="read", arguments="{}"),
                )
            ]
        ),
        SimpleNamespace(),
    ]
    monkeypatch.setattr(
        litellm_api,
        "completion",
        lambda **kwargs: iter(
            SimpleNamespace(choices=[SimpleNamespace(delta=delta)], usage=None)
            for delta in deltas
        ),
    )
    progress, visible = [], []
    output, _ = get_litellm_completion(
        [{"role": "user", "content": "Read the file"}],
        model="test/model",
        stream=True,
        on_chunk=visible.append,
        on_stream_progress=lambda: progress.append(True),
    )
    assert len(progress) == 2
    assert visible == []
    assert output.tool_calls[0].function.name == "read"
