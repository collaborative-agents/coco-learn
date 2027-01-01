"""Human recording reader. Only activity events cross the UserSense v2 boundary."""

import base64
import json
import subprocess
from bisect import bisect_left
from decimal import Decimal
from itertools import groupby
from pathlib import Path

SECOND = 1_000_000_000


def start_event(screen):
    return {
        "type": "start",
        "version": 2,
        "id": "start-1",
        "modalities": ["foreground", "screen"] if screen else ["foreground"],
    }


def foreground(raw, withheld=()):
    import zstandard

    path = raw / "foreground_timeline.jsonl"
    stream = path.open() if path.exists() else zstandard.open(str(path) + ".zst", "rt")
    # Do not carry a title observed during a withheld span into a later
    # window, even if the requested slice starts just after the blackout.
    spans = iter(sorted(withheld))
    span = next(spans, None)
    previous, last = None, -1
    with stream:
        for line in stream:
            row = json.loads(line, parse_float=Decimal)
            t = Decimal(row["monotonic_elapsed_seconds"]) * SECOND
            if t < last or t < 0:
                raise ValueError(f"Unordered foreground journal in {raw}")
            last = t
            focus = row.get("focused") if row["status"] == "observed" else None
            while span and t >= span[1]:
                span = next(spans, None)
            if span and span[0] <= t:
                focus = None
            sample = {k: (focus or {}).get(k) for k in ("app", "window_id", "title")}
            if sample != previous:
                yield t, sample
                previous = sample


def activities(persona, day, offset, windows, samples):
    times = [t for t, _ in samples]
    for w in windows:
        start, end = w["start_ns"], w["end_ns"]
        first, stop = bisect_left(times, start), bisect_left(times, end)
        focus = (
            samples[stop - 1][1]
            if stop
            else dict.fromkeys(("app", "window_id", "title"))
        )
        changes = [{"at_ns": int(t), **s} for t, s in samples[first:stop]]
        yield {
            "type": "trigger",
            "kind": "activity",
            "source": "desktop",
            "id": f"{persona}/{day}/{w['window_id']}",
            "day": day,
            "day_start_offset_ms": offset,
            "at_ms": (end + 999_999) // 1_000_000,
            "payload": {
                "boundary": "support_window",
                "start_ms": start // 1_000_000,
                "start_ns": start,
                "end_ns": end,
                "activity": {**focus, "foreground_changes": changes},
            },
        }


def reviewed_windows(subject: Path, entry, start, count):
    review = json.loads((subject / entry["human_annotations"]).read_text())
    with (subject / entry["proactive_support_steps"]).open() as stream:
        rows = sorted(map(json.loads, stream), key=lambda w: w["end_ns"])
    keys = set()
    for row in rows:
        key = row["window_id"]
        if not key or key in keys or not 0 <= row["start_ns"] <= row["end_ns"]:
            raise ValueError(f"Invalid window {key}")
        keys.add(key)
        if review["session"] != entry["session_id"] or (
            not row.get("withheld") and row["session_id"] != review["session"]
        ):
            raise ValueError(f"Mismatched recording at {key}")
    if {r["window_id"] for r in rows if r.get("final_need_support") == "yes"} != {
        k for k, v in review["windows"].items() if not v.get("withheld")
    }:
        raise ValueError("Participant review does not cover the labeled windows")
    selected = rows[start - 1 : None if count is None else start - 1 + count]
    if start < 1 or not selected or (count is not None and len(selected) != count):
        raise ValueError(f"Invalid window selection for {len(rows)} windows")
    withheld = [(r["start_ns"], r["end_ns"]) for r in rows if r.get("withheld")]
    return selected, review["windows"], withheld


def reference(row, reviews):
    key = row["window_id"]
    if row.get("withheld"):
        return {"decision": "withheld"}
    answer = reviews.get(key)
    if not answer:
        return {"decision": "unmarked"}
    if not answer["done"] or answer["worth_raising"] not in ("yes", "no"):
        raise ValueError(f"Incomplete review at {key}")
    if answer["worth_raising"] == "no":
        return {
            "decision": "rejected",
            "reason": answer.get("worth_raising_reason"),
            "comment": answer.get("worth_raising_comment"),
        }
    tasks = [t for t in answer["tasks"] if t not in answer["tasks_no"]]
    if answer.get("tasks_own"):
        tasks.append(answer["tasks_own"])

    def approved(field):
        values = [k for k, v in answer[field].items() if v == "yes"]
        values.extend(answer.get(field + "_added", []))
        if answer.get(field + "_own"):
            values.append(answer[field + "_own"])
        return list(dict.fromkeys(values))

    return {
        "decision": "raise",
        "root": answer.get("same_raising_as") or key,
        "tasks": tasks,
        "dimensions": approved("dimensions"),
        "horizon": approved("horizon"),
        "urgency": answer.get("urgency_choice") or row.get("urgency"),
        "delivery": answer.get("delivery"),
        "comment": answer.get("worth_raising_comment"),
    }


class Video:
    """Index frame bounds once per day. Display time and capture bounds differ."""

    def __init__(self, path):
        import numpy as np
        import pyarrow.parquet as pq

        self.path = path
        columns = [
            "session_time_lower_ns",
            "session_time_upper_ns",
            "session_time_estimate_ns",
            "frame_index",
            "pts_ns",
            "valid",
        ]
        table = pq.read_table(
            path.with_name("video_frames.parquet"), columns=columns
        ).drop_null()
        table = table.filter(table["valid"])
        self.lower, self.upper, self.time, self.index, self.pts = (
            table[k].to_numpy() for k in columns[:-1]
        )
        if not len(self.time) or any(
            (np.diff(a) < 0).any() for a in (self.time, self.pts, self.index)
        ):
            raise ValueError(f"Missing or non-monotone frame index for {path}")

    def knots(self):
        # Piecewise linear mapping in both directions, retaining discontinuities.
        import numpy as np

        jumps = np.flatnonzero(
            (np.diff(self.pts) > SECOND) | (np.diff(self.time) > SECOND)
        )
        indices = np.unique(
            np.r_[0 : len(self.time) : 100, jumps, jumps + 1, len(self.time) - 1]
        )
        return [
            [int(self.time[i]) / SECOND, int(self.pts[i]) / SECOND] for i in indices
        ]

    def screens(self, start, end):
        import numpy as np

        lo, hi = self.time.searchsorted([start, end])
        # Never expose frames whose uncertainty interval touches the next window.
        eligible = (
            np.flatnonzero((self.lower[lo:hi] >= start) & (self.upper[lo:hi] < end))
            + lo
        )
        if not len(eligible):
            return []
        from imageio_ffmpeg import get_ffmpeg_exe

        def decode(i, *args):
            return subprocess.check_output(
                [
                    get_ffmpeg_exe(),
                    "-v",
                    "error",
                    "-ss",
                    f"{self.pts[i] // 1000}us",
                    "-i",
                    self.path,
                    "-an",
                    *args,
                ]
            )

        selected = [eligible[0]]
        if len(eligible) > 1:
            # UserSense foreground+screen: baseline and up to two strongest
            # adjacent native-resolution RGB changes. Trim before the split.
            offsets = self.index[eligible] - self.index[eligible[0]]
            filters = [f"trim=end_frame={offsets[-1] + 1}"]
            if offsets[-1] + 1 != len(offsets):
                ranges = []
                for _, group in groupby(
                    enumerate(offsets), lambda pair: pair[1] - pair[0]
                ):
                    values = [n for _, n in group]
                    ranges.append(f"between(n,{values[0]},{values[-1]})")
                filters.append("select='" + "+".join(ranges) + "'")
            graph = ",".join(filters) + (
                ",format=gbrp,split[a][b];[a]setpts=N/FRAME_RATE/TB[prev];"
                "[b]trim=start_frame=1,setpts=N/FRAME_RATE/TB[next];"
                "[next][prev]psnr=stats_file=-:shortest=1"
            )
            stats = decode(
                eligible[0],
                "-filter_complex",
                graph,
                "-fps_mode",
                "passthrough",
                "-f",
                "null",
                "-",
            )
            changes = []
            for i, line in zip(eligible[1:], stats.decode().splitlines(), strict=True):
                fields = dict(item.split(":") for item in line.split())
                mse = sum(float(fields["mse_" + c]) for c in "rgb")
                if mse >= 8000:
                    changes.append((mse, i))
            selected.extend(i for _, i in sorted(changes, key=lambda p: -p[0])[:2])

        result = []
        for i in sorted(selected):
            jpg = decode(
                i,
                "-frames:v",
                "1",
                "-vf",
                "scale='min(1280,iw)':-2",
                "-f",
                "image2pipe",
                "-c:v",
                "mjpeg",
                "pipe:1",
            )
            if not jpg:
                raise ValueError(f"Failed to decode frame {self.index[i]}")
            result.append(
                {
                    "frame_index": int(self.index[i]),
                    "session_time_ns": int(self.time[i]),
                    "jpeg_base64": base64.b64encode(jpg).decode("ascii"),
                }
            )
        return result
