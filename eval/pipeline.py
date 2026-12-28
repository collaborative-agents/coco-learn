"""Run the repo's proactive models on UserSense events without a live desktop."""

import base64
import json
from collections import deque
from dataclasses import asdict
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace

from proactive_tutor.agents.tutor import TutorAgent
from proactive_tutor.instant_suggestion import (
    _build_user_prompt,
    _load_instant_system_prompt,
    _parse_instant_suggestion,
)
from sensing import segment_processor as sensing
from sensing.progress_detector import ProgressDetector

from .replay import SECOND

# desktop/src/main/services/intervention-policy.ts
ACTIONABLE = {
    "stuck",
    "mistake",
    "inefficient",
    "ai_struggle",
    "discernment_opportunity",
}


class Coco:
    def __init__(self, model, writer_model, scenario, interval, tools):
        self.model = model
        self.scenario = scenario
        self.tools = tools
        self.interval = interval
        self.next_check = None
        self.step = self.requests = 0
        self.history = deque(maxlen=5)
        self.shown = deque(maxlen=6)
        self.counts = dict.fromkeys(
            ("delegation", "description", "discernment", "diligence"), 0
        )
        self.state = {
            f"{name}_introduced": False for name in ("framework", *self.counts)
        }
        self.observer_prompt = sensing._load_observer_prompt(scenario)
        # Use the synchronous parts of ProgressDetector. Never start its real-time
        # worker, attach a screen, or contact a running tutor for personal context.
        self.detector = ProgressDetector(
            SimpleNamespace(_observer_model=model), None, None, scenario=scenario
        )
        self.writer = TutorAgent(
            writer_model or model,
            _load_instant_system_prompt(scenario),
            enable_memory_tool=False,
            enable_screen_tool=False,
        )

    def handle(self, event):
        if event["type"] == "start":
            return {"type": "ready", "in_reply_to": event["id"]}, {}
        payload = event["payload"]
        activity = payload["activity"]
        offset = event["day_start_offset_ms"] / 1000
        now = offset + payload["end_ns"] / SECOND
        if self.next_check is None:
            self.next_check = offset + payload["start_ns"] / SECOND + self.interval
        self.step += 1
        reply = {"type": "prediction", "trigger_id": event["id"], "support": []}
        with TemporaryDirectory() as tmp:
            images = []
            for frame in activity.get("screens", []):
                path = Path(tmp) / f"{frame['frame_index']}.jpg"
                path.write_bytes(base64.b64decode(frame["jpeg_base64"]))
                images.append(str(path))
            trace = self.decide(now, event, images)
        if "invalid_output" in trace:
            reply["workflow"] = None
            reply["output_failure"] = {
                "kind": "invalid_output",
                "attempts": 1,
                "step": self.step,
                "last_request": self.requests,
            }
            return reply, trace
        card = trace.get("suggestion")
        obs = trace["observer"]
        if card and card["kind"] != "abstain":
            # The suggestion is the actual offer. Observer candidate tasks can differ.
            urgency = obs.get("urgency") or "now"
            trace["urgency_source"] = (
                "observer" if obs.get("urgency") else "immediate display"
            )
            reply["support"] = [{"tasks": [card["copyText"]], "urgency": urgency}]
        return reply, trace

    def decide(self, now, event, images):
        payload = event["payload"]
        activity = payload["activity"]
        focus = {k: v for k, v in activity.items() if k != "screens"}
        recent = "\n".join(
            f"t-{now - h['ts']:.0f}s {h['obs']}" for h in list(self.history)[-3:]
        )
        frames = "\n".join(
            f"Screenshot {i} at {s['session_time_ns'] / SECOND:.3f}s"
            for i, s in enumerate(activity.get("screens", []), 1)
        )
        conversation = "\n".join(self.shown)
        prompt = (
            f"<conversation_history>{conversation}</conversation_history>\n"
            f"<recent_observations>{recent}</recent_observations>\n"
            f"<user_input>Periodic snapshot, {event['day']}, session seconds "
            f"{payload['start_ns'] / SECOND:.3f} to {payload['end_ns'] / SECOND:.3f}</user_input>\n"
            f"<foreground>{json.dumps(focus, ensure_ascii=False)}</foreground>\n"
            f"<screenshots>{frames}</screenshots>"
        )
        self.requests += 1
        raw, _ = sensing._observe(
            prompt, images, model=self.model, system_prompt=self.observer_prompt
        )
        try:
            obs = json.loads(sensing._extract_json_block(raw) or "")
        except json.JSONDecodeError:
            obs = None
        if not isinstance(obs, dict) or (
            self.scenario == "ai_upskilling"
            and obs.get("need_support") not in ("yes", "no")
        ):
            return {"invalid_output": {"stage": "observer", "raw": raw}}
        status = sensing._classify_observation_status(
            self.scenario, raw, session_active=True
        )
        trace = {"observer": obs, "status": status}
        history = list(self.history)
        self.history.append({"ts": now, "obs": raw, "type": "snapshot"})
        task = sensing._extract_task_label(raw)
        judgment = None
        if self.scenario == "ai_upskilling":
            if now < self.next_check:
                return dict(trace, outcome="Waiting for judge interval")
            self.next_check = now + self.interval
            user = self.detector._build_judge_user_prompt(
                task or "Current desktop task",
                history,
                list(self.shown),
                now,
                fresh_obs=raw,
                curriculum_state=self.state,
                competency_counts=self.counts,
            )
            self.requests += 1
            judgment = self.detector._run_judge(user)
            if judgment.raw.startswith("ERROR:"):
                raise RuntimeError("Judge request failed")
            trace["judge"] = asdict(judgment)
            if not judgment.should_intervene:
                return dict(trace, outcome="Judge declined")
            raw = (
                f"[{judgment.trigger_type} trigger — {judgment.struggle_category}] "
                f"{judgment.evidence}\n\n{raw}"
            )
        elif status not in ACTIONABLE:
            return dict(trace, outcome="No actionable status")

        # Same writer and parser as suggestion/instant, with retrieval disabled.
        user = _build_user_prompt(
            raw,
            task,
            self.tools,
            has_screenshots=bool(images),
            curriculum_state=self.state,
            competency_counts=self.counts,
        )
        self.requests += 1
        text, _ = self.writer.tutor_with_metrics(
            user, image_paths=images[-1:], operation="instant_suggestion"
        )
        try:
            card = _parse_instant_suggestion(text)
        except (ValueError, AttributeError, TypeError):
            return dict(trace, invalid_output={"stage": "writer", "raw": text})
        shown = card["kind"] != "abstain"
        if judgment:
            self.detector._recent_nudges.append(
                {
                    "ts": now,
                    "trigger_type": judgment.trigger_type,
                    "outcome": "shown" if shown else "abstained",
                }
            )
        if shown:
            self.shown.append(
                f"[{now:.1f}s] [Coco suggestion]: {card['title']} — {card['copyText']}"
            )
            if judgment and judgment.trigger_type == "framework_introduction":
                self.state["framework_introduced"] = True
            # Reveals are user actions. Replay has no evidence of a click.
        return dict(
            trace, suggestion=card, outcome="Raised" if shown else "Writer abstained"
        )
