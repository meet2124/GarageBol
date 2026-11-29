"""Real-audio comparison of Sarvam `codemix` vs `transcribe` on the SAME recordings.

Needs: SARVAM_API_KEY, and your own recordings + manifest in backend/eval/audio/ (git-ignored - personal voices are never
committed). See eval/manifest.example.json and docs/SARVAM_EVAL.md. Run from backend/:

    SARVAM_API_KEY=... PYTHONPATH=. python -X utf8 eval/run_sarvam_eval.py [--modes codemix transcribe] [--language auto] [--category hindi]

Every number printed is computed from your recordings in this run. With no recordings it prints nothing but instructions.
Metric definitions: app/services/metrics.py (WER word-level, CER grapheme-level, plate exact match, item/detail accuracy,
language-detection accuracy). Writes results/results.csv, results/summary.md and results/compare.md (git-ignored).
Calls the real API once per file per mode. The script never declares a winner.
"""
import argparse
import csv
import hashlib
import json
import os
import sys
import time
from collections import defaultdict
from pathlib import Path

from app.services import metrics
from app.services.extraction import build_draft
from app.speech.base import ProviderUnavailable, TranscriptionFailed
from app.speech.sarvam import SarvamProvider
from app.speech.service import MAX_AUDIO_SECONDS, wav_duration_seconds

HERE = Path(__file__).parent
AUDIO = HERE / "audio"
RESULTS = HERE / "results"
CATEGORIES = ("hindi", "gujarati", "hinglish", "mixed", "registration", "repair", "noise")  # suggested folders/labels


def summarise(rs: list[dict]) -> dict:
    """All metrics for a group of rows. A metric with nothing to compare is None (shown as n/a), never 0."""
    n = len(rs)

    def frac(rows, field):
        rows = [r for r in rows if r[field] != ""]
        return (sum(bool(r[field]) for r in rows), len(rows)) if rows else None

    def mean(field):
        vals = [r[field] for r in rs if r[field] != ""]
        return (sum(vals) / len(vals), len(vals)) if vals else None

    items = [r for r in rs if r["item_f1"] != ""]
    return {
        "files": n, "failed": sum(bool(r["error"]) for r in rs), "empty": sum(bool(r["empty"]) for r in rs),
        "wer": mean("wer"), "cer": mean("cer"), "plate": frac(rs, "plate_ok"), "items": frac(rs, "items_ok"),
        "item_recall": (sum(r["item_recall"] for r in items) / len(items), len(items)) if items else None,
        "details": frac(rs, "details_ok"), "language": frac(rs, "language_ok"),
        "latency_ms": sum(r["ms"] for r in rs) // n if n else 0,
    }


def fmt_frac(x):
    return "n/a" if x is None else f"{x[0]}/{x[1]}"


def fmt_mean(x):
    return "n/a" if x is None else f"{x[0]:.2f} ({x[1]} refs)"


def table_row(label: list[str], s: dict) -> str:
    cells = [*label, s["files"], s["failed"], s["empty"], fmt_mean(s["wer"]), fmt_mean(s["cer"]), fmt_frac(s["plate"]), fmt_frac(s["items"]),
             fmt_frac(s["details"]), fmt_frac(s["language"]), s["latency_ms"]]
    return "| " + " | ".join(str(c) for c in cells) + " |"


HEAD = ["files", "failed", "empty", "mean WER", "mean CER", "plate exact", "items exact", "details exact (incl. front/rear)", "language correct", "mean ms"]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--modes", nargs="+", default=["codemix", "transcribe"], choices=["codemix", "transcribe"])
    ap.add_argument("--language", default="auto", help="auto (Sarvam detects), or hi-IN / gu-IN / en-IN")
    ap.add_argument("--category", help="only evaluate manifest entries with this category")
    args = ap.parse_args()

    manifest = AUDIO / "manifest.json"
    if not manifest.exists():
        print(f"No {manifest}. Put your recordings (any sub-folders, e.g. {', '.join(CATEGORIES)}) and a manifest.json there "
              "(format: eval/manifest.example.json). Nothing was run.")
        return 1
    if not os.getenv("SARVAM_API_KEY"):
        print("SARVAM_API_KEY is not set. Nothing was run.")
        return 1
    cases = [c for c in json.loads(manifest.read_text(encoding="utf-8")) if not args.category or c.get("category") == args.category]
    provider = SarvamProvider()
    RESULTS.mkdir(exist_ok=True)
    rows: list[dict] = []
    for c in cases:
        path = AUDIO / c["file"]
        if not path.exists():
            print(f"skip {c['file']}: file not found")
            continue
        secs = wav_duration_seconds(path.read_bytes())
        if secs is not None and secs > MAX_AUDIO_SECONDS:
            print(f"skip {c['file']}: {secs:.0f}s is over the {int(MAX_AUDIO_SECONDS)}s limit")
            continue
        for mode in args.modes:
            t0 = time.perf_counter()
            transcript, detected, error = "", None, ""
            try:
                res = provider.transcribe(str(path), args.language, "hints", mode=mode)
                transcript, detected = res.text, res.detected_language
            except (TranscriptionFailed, ProviderUnavailable) as e:
                error = getattr(e, "code", "error")
            ms = int((time.perf_counter() - t0) * 1000)
            draft, _ = build_draft(transcript) if transcript else (None, None)
            got_items = sorted(i.key for i in draft.items if i.key) if draft else []
            got_detail = [(i.key, i.placement) for i in draft.items if i.key] if draft else []
            want_keys = sorted(metrics.parse_expected_item(x)[0] for x in c.get("expected_items", []))
            ref = c.get("expected_transcript")
            scored = metrics.item_scores(want_keys, got_items) if "expected_items" in c else None
            lang_ok = metrics.language_match(c.get("expected_language"), detected) if c.get("expected_language") else None
            rows.append({
                "file": c["file"], "audio_sha256": hashlib.sha256(path.read_bytes()).hexdigest()[:16], "audio_bytes": path.stat().st_size,
                "category": c.get("category", ""), "speaker": c.get("speaker", ""), "noise": c.get("noise", ""),
                "mode": mode, "ms": ms, "error": error, "empty": (not transcript and not error),
                "transcript": transcript, "expected_transcript": ref or "", "detected_language": detected or "",
                "wer": round(metrics.wer(ref, transcript), 3) if ref and transcript else "",
                "cer": round(metrics.cer(ref, transcript), 3) if ref and transcript else "",
                "plate_expected": c.get("expected_plate") or "", "plate_got": (draft.vehicle_number if draft else "") or "",
                "plate_ok": (c.get("expected_plate") == (draft.vehicle_number if draft else None)) if "expected_plate" in c else "",
                "items_expected": " ".join(c.get("expected_items", [])), "items_got": " ".join(f"{k}:{p}" if p else k for k, p in got_detail),
                "items_ok": scored["exact"] if scored else "", "item_f1": round(scored["f1"], 3) if scored else "",
                "item_recall": round(scored["recall"], 3) if scored else "",
                "details_ok": metrics.detail_match(c["expected_items"], got_detail) if "expected_items" in c else "",
                "language_ok": lang_ok if lang_ok is not None else "",
            })
            print(f"{c['file']:36} {mode:10} {ms:5d} ms  {error or 'ok'}")
    if not rows:
        print("No recordings were evaluated.")
        return 1

    with (RESULTS / "results.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)

    lines = ["# Sarvam evaluation (this run, your recordings)", "",
             f"Language setting: `{args.language}`. Clips evaluated: {len({r['file'] for r in rows})}. Counts are from THIS run only - small samples, not a general accuracy claim.", "",
             "| mode | " + " | ".join(HEAD) + " |", "|" + "---|" * (len(HEAD) + 1)]
    by_mode = defaultdict(list)
    for r in rows:
        by_mode[r["mode"]].append(r)
    for mode, rs in by_mode.items():
        lines.append(table_row([mode], summarise(rs)))
    for title, field in (("By category", "category"), ("By background noise", "noise"), ("By speaker", "speaker")):
        values = sorted({r[field] for r in rows if r[field]})
        if len(values) > 1:
            lines += ["", f"## {title}", "", f"| {field} | mode | " + " | ".join(HEAD) + " |", "|" + "---|" * (len(HEAD) + 2)]
            for v in values:
                for mode, rs in by_mode.items():
                    sub = [r for r in rs if r[field] == v]
                    if sub:
                        lines.append(table_row([v, mode], summarise(sub)))
    lines += ["", "_This script does not declare a winner. Compare the counts, then read `compare.md` by eye. Change `SARVAM_MODE` only if one mode is better "
              "on the speakers and noise you care about, with enough clips to mean something. 'n/a' means the manifest had nothing to compare for that metric._"]
    side = ["# Same recording, each mode", ""]
    for fname in dict.fromkeys(r["file"] for r in rows):
        side.append(f"## {fname}")
        file_rows = [x for x in rows if x["file"] == fname]
        for r in file_rows:
            side += [f"- **{r['mode']}** ({r['ms']} ms, language {r['detected_language'] or 'not reported'}){' - ERROR ' + r['error'] if r['error'] else ''}: {r['transcript'] or '(empty)'}",
                     f"  - plate: expected `{r['plate_expected']}` got `{r['plate_got']}` / items expected `{r['items_expected']}` got `{r['items_got']}` / WER {r['wer'] or 'n/a'} CER {r['cer'] or 'n/a'}"]
        if file_rows[0]["expected_transcript"]:
            side.append(f"- expected: {file_rows[0]['expected_transcript']}")
        side.append("")
    (RESULTS / "compare.md").write_text("\n".join(side), encoding="utf-8")
    (RESULTS / "summary.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n" + "\n".join(lines))
    return 0


if __name__ == "__main__":
    sys.exit(main())
