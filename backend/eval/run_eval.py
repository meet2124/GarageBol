"""Text-level evaluation of GarageBol's extraction layer.

IMPORTANT: this evaluates *transcripts typed in*, not audio. It measures plate/model/item extraction given a perfect
transcript. It says nothing about speech-recognition accuracy (WER) - that needs reference audio, which this repo does
not contain. WER and latency are reported as "n/a" unless a `hypothesis` + `reference` pair is supplied.

Run:  python -X utf8 eval/run_eval.py            (from backend/, with PYTHONPATH=.)
      python -X utf8 eval/run_eval.py --write    (also rewrites docs/SPEECH_EVAL.md)
"""
import json
import sys
import time
from collections import defaultdict
from pathlib import Path

from app.services.extraction import build_draft, can_confirm, validate

HERE = Path(__file__).parent


def wer(reference: str, hypothesis: str) -> float:
    r, h = reference.split(), hypothesis.split()
    d = [[0] * (len(h) + 1) for _ in range(len(r) + 1)]
    for i in range(len(r) + 1):
        d[i][0] = i
    for j in range(len(h) + 1):
        d[0][j] = j
    for i in range(1, len(r) + 1):
        for j in range(1, len(h) + 1):
            d[i][j] = min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (r[i - 1] != h[j - 1]))
    return d[-1][-1] / max(1, len(r))


def evaluate():
    cases = json.loads((HERE / "utterances.json").read_text(encoding="utf-8"))
    rows, per_group = [], defaultdict(lambda: [0, 0])
    plate_ok = model_ok = items_ok = create_ok = 0
    latencies = []
    for c in cases:
        t0 = time.perf_counter()
        draft, reg = build_draft(c["text"])
        latencies.append((time.perf_counter() - t0) * 1000)
        issues = validate(draft, reg if reg.status == "invalid" else None)
        got_items = sorted(i.key for i in draft.items if i.key)
        want_items = sorted(c["items"])
        p, m, it = draft.vehicle_number == c["plate"], draft.vehicle_model == c["model"], got_items == want_items
        # "successful job creation" = a draft the server would allow to be confirmed, with the CORRECT plate and items
        created = can_confirm(issues) and p and it
        expected_creatable = c["plate"] is not None and bool(c["items"])
        create_ok += (created == expected_creatable)
        plate_ok += p
        model_ok += m
        items_ok += it
        per_group[c["group"]][0] += p and m and it
        per_group[c["group"]][1] += 1
        rows.append((c["id"], c["group"], p, m, it, c["plate"], draft.vehicle_number, c["model"], draft.vehicle_model, want_items, got_items))
    n = len(cases)
    return {
        "n": n, "plate": plate_ok, "model": model_ok, "items": items_ok, "create": create_ok,
        "avg_ms": sum(latencies) / n, "groups": dict(per_group), "rows": rows,
    }


def render(res) -> str:
    n = res["n"]
    pct = lambda k: f"{res[k]}/{n} ({100 * res[k] / n:.0f}%)"  # noqa: E731
    lines = [
        "# Text-level extraction evaluation (generated)",
        "",
        "> **What this is:** the extractor run on typed transcripts in `backend/eval/utterances.json`. A perfect transcript is assumed.",
        "> **What this is NOT:** speech-recognition accuracy. No audio was recorded or transcribed for these numbers. Word error rate (WER) and real",
        "> end-to-end latency are therefore **not measured** (n/a). Real-microphone and noisy-workshop results must be added by the team (see `docs/TESTING.md`).",
        "> **Caveat:** these utterances were written by the developers and the extractor was fixed after early misses were seen (e.g. Gujarati 'change' matching 'chain'). Treat the numbers as an optimistic regression check, not an accuracy claim.",
        "",
        "| Metric | Result |",
        "|---|---|",
        f"| Utterances | {n} |",
        f"| Registration exact match (incl. correctly leaving it unknown) | {pct('plate')} |",
        f"| Vehicle model match (incl. correctly leaving it unknown) | {pct('model')} |",
        f"| Repair-item set match | {pct('items')} |",
        f"| Job-draft outcome correct (confirmable with correct data when expected; not confirmable otherwise) | {pct('create')} |",
        f"| Extraction time per utterance (CPU, text only) | {res['avg_ms']:.2f} ms average |",
        "| Word error rate | n/a (no reference audio) |",
        "| Transcription latency | n/a (no audio engine run) |",
        "",
        "## By group (all three of plate, model and items correct)",
        "",
        "| Group | Fully correct |",
        "|---|---|",
    ]
    for g, (ok, tot) in res["groups"].items():
        lines.append(f"| {g} | {ok}/{tot} |")
    misses = [r for r in res["rows"] if not (r[2] and r[3] and r[4])]
    lines += ["", "## Misses (kept visible on purpose)", ""]
    if not misses:
        lines.append("None.")
    for r in misses:
        lines.append(f"- `{r[0]}` ({r[1]}): plate want `{r[5]}` got `{r[6]}`; model want `{r[7]}` got `{r[8]}`; items want {r[9]} got {r[10]}")
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    out = render(evaluate())
    print(out)
    if "--write" in sys.argv:
        (HERE.parent.parent / "docs" / "SPEECH_EVAL.md").write_text(out, encoding="utf-8")
