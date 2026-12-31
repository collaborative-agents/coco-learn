import json
from unittest.mock import Mock

import pytest

from .pipeline import Coco


@pytest.mark.parametrize("decision", ["yes", "no", "missing_task"])
def test_replay_routes_observer_fields_directly_to_writer(monkeypatch, decision):
    agent = Coco("test", None, "ai_upskilling", 0, ["claude"])
    observer = {
        "observation": "The AI exported v13 while Canva shows v10.",
        "need_support": "no" if decision == "no" else "yes",
        "status": "progress", "rationale": "The preview is stale.",
        "candidate_tasks": [] if decision == "missing_task" else ["Compare the bundle versions"],
        "evidence": ["10:20 Canva shows v10."], "urgency": "can_wait",
    }
    monkeypatch.setattr("eval.pipeline.sensing._observe", lambda *a, **kw: (json.dumps(observer), {}))
    agent.writer.tutor_with_metrics = Mock(return_value=(
        "<kind>content</kind><title>Check the bundle</title><body>Compare the versions.</body>", {},
    ))
    _, trace = agent.handle({
        "type": "trigger", "id": "test/day-1/w1", "day": "day-1", "day_start_offset_ms": 0,
        "payload": {"start_ns": 0, "end_ns": 1_000_000_000, "activity": {}},
    })
    assert "judge" not in trace
    if decision == "yes":
        assert trace["outcome"] == "Raised"
        prompt = agent.writer.tutor_with_metrics.call_args.args[0]
        block = prompt.split("<observer_report>\n")[1].split("\n</observer_report>")[0]
        assert json.loads(block) == observer
        assert "ai_tools_context" not in prompt
        assert "<memory>" not in prompt
        assert agent.requests == 2
    else:
        agent.writer.tutor_with_metrics.assert_not_called()
        assert trace["outcome"] == "No concrete observer opportunity"
