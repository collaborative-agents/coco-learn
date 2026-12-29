"""
Stateless instant-suggestion generator.

Given a single observation (plus optional task label and user context),
produce a ready-to-use suggestion that the desktop UI can reveal immediately
when the user clicks "Help me with this".

Two kinds of suggestion are produced (decided by the LLM):
  - ``content``  : a finished artifact (email, Slack message, …) to copy.
  - ``delegate`` : a complete task prompt the user can run with Coco.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

from external_api.types import LLMCallMetrics
from proactive_tutor.agents.tutor import TutorAgent


def _load_instant_system_prompt(scenario: str) -> str:
    prompt_dir = "prompts_worker" if scenario == "ai_upskilling" else "prompts_everyday"
    prompt_path = Path(__file__).parent / prompt_dir / "instant_suggestion.txt"
    return prompt_path.read_text(encoding="utf-8")

_VALID_KINDS = {"content", "delegate"}

# Matches <tag>...</tag>, dot-all and case-insensitive — mirrors the parsing
# convention used for guidance output in tutor_server._process_guidance.
_any_xml_tag_re = re.compile(r"</?[a-zA-Z_][a-zA-Z0-9_]*>", re.IGNORECASE)


def _xml_tag(tag: str, text: str) -> str | None:
    m = re.search(rf"<{tag}>(.*?)</{tag}>", text, re.DOTALL | re.IGNORECASE)
    return m.group(1).strip() if m else None


def _strip_xml_artifacts(text: str) -> str:
    return _any_xml_tag_re.sub("", text).strip()


def _optional_text(value: object) -> str | None:
    text = _strip_xml_artifacts(str(value)) if value else ""
    return text or None


def _build_user_prompt(
    observation: str,
    task_label: str | None,
    memory: str = "",
    has_screenshots: bool = False,
    curriculum_state: dict | None = None,
    competency_counts: dict | None = None,
    observer_report: dict | None = None,
    tutorial_status: dict | None = None,
) -> str:
    parts: list[str] = []
    if task_label:
        parts.append(f"<task_label>\n{task_label}\n</task_label>")
    if observer_report is not None:
        parts.append(
            "<observer_report>\n"
            + json.dumps(observer_report, ensure_ascii=False)
            + "\n</observer_report>"
        )
    else:
        parts.append(f"<observation>\n{observation}\n</observation>")
    if tutorial_status:
        parts.append("<tutorial_status>\n" + json.dumps(tutorial_status) + "\n</tutorial_status>")
    if memory:
        parts.append(f"<memory>\n{memory}\n</memory>")
    if curriculum_state:
        parts.append(
            "<curriculum_state>\n"
            + "\n".join(f"  {key}: {value}" for key, value in curriculum_state.items())
            + "\n</curriculum_state>"
        )
    if competency_counts:
        parts.append(
            "<recurrence_counts>\n"
            + "\n".join(f"  {key}: {value}" for key, value in competency_counts.items())
            + "\n</recurrence_counts>"
        )
    if has_screenshots:
        parts.append(
            "<screenshots>\n"
            "Screenshot image(s) of the user's current screen are attached to "
            "this message. Use them as the primary visual context.\n"
            "</screenshots>"
        )
    return "\n\n".join(parts)


def _parse_instant_suggestion(raw: str) -> dict:
    """Parse the LLM output into a normalized suggestion dict.

    Primary path is the XML-tag format described in the system prompt. Falls
    back to a JSON object if the model returned one instead. Raises ValueError
    when nothing usable can be parsed so the caller can fall back to the
    existing chat flow.
    """
    raw = (raw or "").strip()

    kind = _xml_tag("kind", raw)
    title = _xml_tag("title", raw)
    body = _xml_tag("body", raw)
    target_tool = _xml_tag("targetTool", raw)
    prompt = _xml_tag("prompt", raw)
    four_d_dimension = _xml_tag("four_d_dimension", raw)
    teaching_depth = _xml_tag("teaching_depth", raw)
    # Optional one-sentence explanation shown before the suggestion itself.
    explanation = {
        key: _xml_tag(tag, raw)
        for key, tag in (
            ("noticed", "noticed"),
            ("aiCan", "ai_can"),
            ("why", "why"),
            ("check", "check"),
        )
    }

    # Fallback: model returned a JSON object instead of XML tags.
    if kind is None and body is None and prompt is None:
        # Imported lazily to avoid a circular import at module load time.
        from proactive_tutor.tutor_server import _extract_json_object

        obj = _extract_json_object(raw)
        if obj:
            kind = obj.get("kind") or kind
            title = obj.get("title") or title
            body = obj.get("body") or body
            target_tool = obj.get("targetTool") or obj.get("target_tool") or target_tool
            prompt = obj.get("prompt") or prompt
            four_d_dimension = obj.get("four_d_dimension") or four_d_dimension
            teaching_depth = obj.get("teaching_depth") or teaching_depth
            explanation = {
                "noticed": obj.get("noticed"),
                "aiCan": obj.get("ai_can") or obj.get("aiCan"),
                "why": obj.get("why"),
                "check": obj.get("check"),
            }

    kind = (kind or "").strip().lower()
    if kind == "abstain":
        # Nothing worth showing; the desktop drops it instead of a pop-up.
        return {
            "kind": "abstain",
            "title": "",
            "body": None,
            "targetTool": None,
            "prompt": None,
            "copyText": "",
            "fourDDimension": None,
            "teachingDepth": None,
            **dict.fromkeys(explanation),
        }
    if kind not in _VALID_KINDS:
        # Infer from which payload field is present; default to content.
        kind = "delegate" if (prompt and not body) else "content"

    title = _strip_xml_artifacts(title or "Suggestion")
    body = _strip_xml_artifacts(body) if body else None
    prompt = _strip_xml_artifacts(prompt) if prompt else None
    target_tool = _strip_xml_artifacts(target_tool).lower() if target_tool else None
    four_d_dimension = (
        _strip_xml_artifacts(four_d_dimension).lower()
        if four_d_dimension
        else None
    )
    if four_d_dimension not in {"delegation", "description", "discernment", "diligence"}:
        four_d_dimension = None
    teaching_depth = (
        _strip_xml_artifacts(teaching_depth).lower() if teaching_depth else None
    )
    if teaching_depth not in {"introduce", "reinforce", "deepen"}:
        teaching_depth = None

    if kind == "delegate":
        if not prompt:
            raise ValueError("delegate suggestion missing <prompt>")
        if not target_tool:
            target_tool = "coco"
        copy_text = prompt
    else:  # content
        if not body:
            raise ValueError("content suggestion missing <body>")
        copy_text = body

    return {
        "kind": kind,
        "title": title,
        "body": body,
        "targetTool": target_tool,
        "prompt": prompt,
        "copyText": copy_text,
        "fourDDimension": four_d_dimension,
        "teachingDepth": teaching_depth,
        **{key: _optional_text(value) for key, value in explanation.items()},
    }


def generate_instant_suggestion(
    observation: str,
    task_label: str | None,
    scenario: str,
    ai_tools: list[str],
    model: str,
    memory: str = "",
    image_paths: list[str] | None = None,
    curriculum_state: dict | None = None,
    competency_counts: dict | None = None,
    observer_report: dict | None = None,
    tutorial_status: dict | None = None,
) -> dict:
    suggestion, _ = generate_instant_suggestion_with_metrics(
        observation, task_label, scenario, ai_tools, model, memory, image_paths,
        curriculum_state, competency_counts, observer_report=observer_report,
        tutorial_status=tutorial_status
    )
    return suggestion


def generate_instant_suggestion_with_metrics(
    observation: str,
    task_label: str | None,
    scenario: str,
    ai_tools: list[str],
    model: str,
    memory: str = "",
    image_paths: list[str] | None = None,
    curriculum_state: dict | None = None,
    competency_counts: dict | None = None,
    observer_report: dict | None = None,
    tutorial_status: dict | None = None,
) -> tuple[dict, LLMCallMetrics]:
    """Generate a single ready-to-use suggestion for *observation*.

    Blocking (performs LLM I/O); call from a thread in async contexts.

    The ``ai_upskilling`` scenario uses a 4D-specific coaching prompt; other
    scenarios retain the ready-to-use everyday assistance prompt.
    ``ai_tools`` is accepted for compatibility with existing callers; saved
    tool selections do not constrain proactive suggestions.
    """
    user_prompt = _build_user_prompt(
        observation,
        task_label,
        memory=memory,
        has_screenshots=bool(image_paths),
        curriculum_state=curriculum_state,
        competency_counts=competency_counts,
        observer_report=observer_report,
        tutorial_status=tutorial_status,
    )
    # Instant suggestions may retrieve relevant long-term or recent activity,
    # but never inspect the live screen: their observation/screenshots were
    # already captured by the proactive sensing flow.
    agent = TutorAgent(
        model,
        _load_instant_system_prompt(scenario),
        enable_memory_tool=True,
        enable_screen_tool=False,
    )
    raw, metrics = agent.tutor_with_metrics(
        user_prompt,
        image_paths=image_paths,
        operation="instant_suggestion",
        max_tool_calls=3,
    )
    return _parse_instant_suggestion(raw), metrics
