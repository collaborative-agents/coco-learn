# Proactive support review

Run from the coco-learn root. The eval uses this checkout's sensing and tutor packages. The `eval` dependency group in [pyproject.toml](../pyproject.toml) supplies the recording readers and FFmpeg. No other checkout, running desktop, server, or scoring model is required.

## Try a recording

Preview the label review without model calls.

```bash
uv run --locked --group eval python -m eval \
  --persona 02-vannessa --quiet
```

For model predictions, select a vision-capable model supported by `external_api.llm`. For example, with `OPENAI_API_KEY` exported and permission to use that provider for these recordings, run a short slice around a reviewed moment.

```bash
uv run --locked --group eval python -m eval \
  --persona 01-daniella --day day-1 --start-window 40 --count 12 \
  --model openai/gpt-4o --ai-tool chatgpt
```

**Keep the outputs private.** A model run sends foreground titles, screenshots, and recent model context to your configured provider. Use an approved provider or a local model. `--foreground-only` omits screenshots. The offline modes `--quiet` and `--predictions` require no model credentials.

- `--data` defaults to `/data/shaoyj/proactive-agent-human-data`. Choose a participant directory with `--persona`. Its `index.json` pairs recording and review by day.
- Omit the range for a whole day. Omit the day too for all days in one session. A slice starts fresh at the one-based position in window close order, including withheld positions. Withheld windows never trigger model calls.
- `--model` selects the observer and judge. The writer uses that model unless you set `--writer-model`. Repeat `--ai-tool` for each available tool. With no configured tools, the 4D prompt asks for content or abstention.
- `--out` selects the output directory. The default is a new directory under `logs/proactive/`. Existing reports and journals are protected against overwrite.

## Read the report

Open the printed `report.html` locally in a browser with H.264 support. It embeds the review data, CSS and JavaScript and links to the original MP4 by relative path. Keep the recording accessible. The session clock is mapped to video timestamps using `video_frames.parquet`.

Click a timeline mark or use **J** and **K** to move through the filtered windows. Use **Focus window** to inspect dense clusters, **Replay window** to watch the evidence, and **All windows** to inspect quiet stretches.

- **Ground truth** uses the participant's `worth_raising`, approved and added tasks, dimensions, urgency, horizon and preferred delivery time. Linked windows retain the original raising ID. A participant can want support while rejecting every suggested task. Rejected proposals and windows the labeler never proposed are distinct. Expand the original label for its rationale and evidence.
- **Observer** shows what the current sensing prompt flagged, including `need_support`, issue, candidate tasks and evidence. A flag can coexist with a quiet model decision.
- **Model** shows the actual suggestion or the reason for silence, including judge evidence and writer abstentions. A 4D card shows the returned competency, teaching depth, explanation, checks, tool and content or prompt. Human support dimensions and 4D coaching competencies are separate taxonomies.

## Replay semantics

The in-process adapter follows the UserSense v2 start/ready handshake and emits one desktop activity trigger per shared window. Focus changes are bounded by the half-open window. Screen replay selects a baseline and up to two strongest adjacent RGB changes above the UserSense threshold. Only valid frames with the entire capture interval inside the window qualify. The agent never receives workflow labels, labeler observations, participant answers, or future activity. It retains recent observations and shown suggestions across the selected days.

The default `ai_upskilling` mode assumes an active session. Each window closes with one observer call. The first close at or after each 120-second interval runs the progress judge. Set `--judge-seconds 0` to check every window. An approved intervention goes to the instant suggestion writer. `--scenario everyday_support` uses the desktop's actionable-status policy instead. The replay uses the current inferred intent as the task and reuses the window observation for the judge and writer. No live capture, personal memory tools, user clicks, or background timers run. A displayed suggestion is recorded as shown, without assuming the user revealed it.

`decisions.jsonl` saves the UserSense prediction and an inspection trace after each shared window. The offer contains the displayed text and observer urgency, defaulting to `now` for immediate display. Interrupting a run after a completed window also produces a partial HTML report. Re-render a matching range with `--predictions path/to/decisions.jsonl` in place of `--model`. Plain UserSense v2 prediction JSONL is also accepted. Only a saved trace can restore intermediate decisions and 4D fields.

Run the tests with `uv run --locked --group eval python -m pytest -q eval`.
