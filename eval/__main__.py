"""Replay proactive support and write a local HTML review, without scoring."""

import argparse
import json
import os
from datetime import datetime
from pathlib import Path
from urllib.parse import quote

from .replay import (
    SECOND,
    Video,
    activities,
    foreground,
    reference,
    reviewed_windows,
    start_event,
)


def options(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--data", type=Path, default=Path("/data/shaoyj/proactive-agent-human-data")
    )
    parser.add_argument(
        "--persona", required=True, help="Participant directory, e.g. 01-daniella"
    )
    parser.add_argument("--day", help="day-1, day-2, ... (default all days)")
    parser.add_argument("--start-window", type=int, default=1)
    parser.add_argument("--count", type=int)
    parser.add_argument(
        "--out", type=Path, help="New output directory under logs/ by default"
    )
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--model", help="Coco provider/model for observer and writer")
    mode.add_argument(
        "--quiet", action="store_true", help="Offline review with a silent baseline"
    )
    mode.add_argument(
        "--predictions",
        type=Path,
        help="Replay saved decisions or UserSense prediction JSONL",
    )
    parser.add_argument("--writer-model", help="Defaults to --model")
    parser.add_argument(
        "--scenario",
        choices=["ai_upskilling", "everyday_support"],
        default="ai_upskilling",
    )
    parser.add_argument(
        "--cooldown-seconds", type=int, default=120, help="Seconds between shown suggestions; 0 disables cooldown"
    )
    parser.add_argument(
        "--ai-tool", action="append", default=[], help="Repeat for each enabled tool ID"
    )
    parser.add_argument("--foreground-only", action="store_true")
    args = parser.parse_args(argv)
    if not args.day and (args.start_window != 1 or args.count is not None):
        parser.error("Choose --day for a window slice")
    if (
        args.cooldown_seconds < 0
        or args.start_window < 1
        or (args.count is not None and args.count < 1)
    ):
        parser.error("Invalid range or suggestion cooldown")
    return args


def load_predictions(path):
    saved = {}
    with path.open() as stream:
        for line in stream:
            record = json.loads(line)
            reply = record.get("prediction", record)
            key = reply["trigger_id"]
            if key in saved:
                raise ValueError(f"Duplicate prediction for {key}")
            saved[key] = (reply, record.get("trace", {}))
    return saved


def validate(event, reply):
    if reply["type"] != "prediction" or reply["trigger_id"] != event["id"]:
        raise ValueError(f"Wrong prediction for {event['id']}")
    support = reply["support"]
    if not isinstance(support, list) or len(support) > 1:
        raise ValueError("Expected zero or one support offer")
    for offer in support:
        tasks = offer["tasks"]
        if (
            offer["urgency"] not in ("now", "can_wait")
            or not isinstance(tasks, list)
            or not 1 <= len(tasks) <= 3
            or not all(isinstance(t, str) and t.strip() for t in tasks)
        ):
            raise ValueError(f"Invalid support offer for {event['id']}")


def render(report, path):
    template = Path(__file__).with_name("review.html").read_text()
    data = json.dumps(report, ensure_ascii=False, allow_nan=False).replace(
        "<", "\\u003c"
    )
    path.write_text(template.replace("__REPORT__", data), encoding="utf-8")


def source(args):
    screen = bool(args.model and not args.foreground_only)
    if args.model:
        from .pipeline import Coco

        agent = Coco(
            args.model,
            args.writer_model,
            args.scenario,
            args.cooldown_seconds,
            args.ai_tool,
        )
        start = start_event(screen)
        ready, _ = agent.handle(start)
        if ready != {"type": "ready", "in_reply_to": start["id"]}:
            raise ValueError("Invalid UserSense handshake")
        mode = f"{args.scenario} · {args.model} · {'foreground + screen' if screen else 'foreground'}"
        if args.scenario == "ai_upskilling":
            mode += (
                f" · suggestion cooldown {args.cooldown_seconds}s"
                if args.cooldown_seconds
                else " · no suggestion cooldown"
            )
        if args.writer_model:
            mode += f" · writer {args.writer_model}"
        if args.ai_tool:
            mode += " · tools " + ", ".join(args.ai_tool)

        def predict(event, video):
            activity = event["payload"]["activity"]
            if screen:
                activity["screens"] = video.screens(
                    event["payload"]["start_ns"], event["payload"]["end_ns"]
                )
            reply, trace = agent.handle(event)
            trace["frames"] = [s["frame_index"] for s in activity.get("screens", [])]
            return reply, trace

        return mode, predict
    if args.predictions:
        saved = load_predictions(args.predictions)

        def lookup(event, video):
            if event["id"] not in saved:
                raise ValueError(f"Missing prediction for {event['id']}")
            return saved[event["id"]]

        return f"Saved predictions · {args.predictions.name}", lookup

    def quiet(event, video):
        return {"type": "prediction", "trigger_id": event["id"], "support": []}, {
            "outcome": "Quiet baseline"
        }

    return "Quiet baseline · no inference", quiet


def run(args):
    subject = (args.data / args.persona).resolve()
    index = json.loads((subject / "index.json").read_text())
    days = sorted(index["days"], key=lambda d: d["day"])
    origin = days[0]["day"]
    if args.day:
        days = [d for d in days if f"day-{d['day']}" == args.day]
    if not days:
        raise ValueError("Day not found in participant index")

    mode, predict = source(args)
    out = (
        args.out
        or Path("logs/proactive") / f"{subject.name}-{datetime.now():%Y%m%d-%H%M%S}"
    )
    out = out.resolve()
    out.mkdir(mode=0o700, parents=True, exist_ok=True)
    report = {"persona": subject.name, "mode": mode, "days": []}
    path = out / "report.html"
    if path.exists():
        raise FileExistsError(path)
    with (out / "decisions.jsonl").open("x") as journal:
        try:
            for entry in days:
                day = {"day": f"day-{entry['day']}", "date": entry["date"], "cards": []}
                report["days"].append(day)
                replay_day(
                    args,
                    entry,
                    (entry["day"] - origin) * 86_400_000,
                    day,
                    predict,
                    journal,
                )
        except (Exception, KeyboardInterrupt):
            report["days"] = [day for day in report["days"] if day["cards"]]
            if report["days"]:
                report["mode"] = "Incomplete run · " + mode
                render(report, path)
                print(f"Partial review saved to {path}")
            raise
    render(report, path)
    return path


def replay_day(args, entry, offset, day, predict, journal):
    subject = (args.data / args.persona).resolve()
    rows, reviews, withheld = reviewed_windows(
        subject, entry, args.start_window, args.count
    )
    workflows = json.loads((subject / entry["workflow"]).read_text())["workflows"]
    video = Video(subject / entry["recording"])
    samples = list(foreground(video.path.parent, withheld))
    events = activities(subject.name, day["day"], offset, rows, samples)
    day.update(
        video=quote(os.path.relpath(video.path, Path(journal.name).parent)),
        knots=video.knots(),
        goals={k: v["goal"] for k, v in workflows.items()},
    )
    for i, (row, event) in enumerate(zip(rows, events, strict=True)):
        if row.get("withheld"):
            reply, trace = None, {"outcome": "Withheld"}
        else:
            if args.model:
                print(f"{event['id']} ({i + 1}/{len(rows)})", flush=True)
            reply, trace = predict(event, video)
            validate(event, reply)
            print(
                json.dumps({"prediction": reply, "trace": trace}),
                file=journal,
                flush=True,
            )
        day["cards"].append(
            {
                "id": row["window_id"],
                "start": row["start_ns"] / SECOND,
                "end": row["end_ns"] / SECOND,
                "workflow": row.get("workflow_id"),
                "reference": reference(row, reviews),
                "label": {
                    k: row[k]
                    for k in (
                        "issue",
                        "llm",
                        "candidate_tasks",
                        "evidence",
                        "dimensions",
                        "kind",
                        "problem_type",
                        "again_because",
                        "urgency",
                        "horizon",
                    )
                    if row.get(k)
                },
                "prediction": reply,
                "trace": trace,
            }
        )


if __name__ == "__main__":
    print(run(options()))
