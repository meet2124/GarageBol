# Sarvam Saaras v4 — real-world evaluation procedure and sheet

> **Status: no real recordings have been run through Sarvam from this repository.** There are no results in this file and
> none may be quoted until the sheet below is filled in from an actual run. Unit tests use a mocked Sarvam service and say
> nothing about recognition quality. Nothing here claims an accuracy percentage.

## What is compared
The **same recordings** sent twice: Sarvam `mode=codemix` (English words stay English, Indic words in native script — the
GarageBol default) and `mode=transcribe` (standard transcription). Everything else is identical (`saaras:v4`, language
`unknown`, same keyterms). Optionally repeat with a forced language (`hi-IN`, `gu-IN`, `en-IN`) to see whether auto-detection helps or hurts.

## Recording plan (aim for 30-60 clips; each ≤ 25 s)
| Category | What to say | Why |
|---|---|---|
| Hindi | Full job sentence in Hindi | baseline |
| Gujarati | Full job sentence in Gujarati | the main target language |
| Hinglish | Hindi with English parts/terms | the most natural workshop speech |
| Gujarati + English terms | "Activa nu front brake pad change karvu che" style | code-mixing |
| Registration numbers | Plate only, e.g. "GJ zero five AB one two three four"; also spoken fast, with "double"/"triple" | plates are the hardest, highest-cost field |
| Repair terminology | Parts/jobs from the catalog and some not in it | measures hints and extraction |
| Speed | The same sentence slow, normal, fast | |
| Speakers | At least 3 different people, ideally including the real target users | accent spread |
| Noise | Quiet room, fan/running engine, street | realistic conditions |

Use a phone or laptop in the browser (so MediaRecorder WebM is what is really sent) **and**, if you want a controlled set, WAV files.
Record where the mechanic would actually speak.

## Collecting clips the same way the app records them
`backend/eval/record.html` records with the app's own capture settings and MIME preference and shows the file's real type, size, duration, reported capture rate and SHA-256 (serve it from localhost: `cd backend/eval && python -m http.server 8765`). Save the downloads into `backend/eval/audio/`. Phone recordings (WAV/M4A) are fine too but are not what the browser sends - label them so in `speaker`/`noise` if you mix them.

## Where the data lives (never committed)
```
backend/eval/audio/            <- your recordings + manifest.json   (git-ignored)
backend/eval/results/          <- results.csv + summary.md           (git-ignored)
backend/eval/manifest.example.json   <- the format, committed
```
`manifest.json` entries: `file`, `category`, `speaker`, `noise`, `expected_transcript` (what was truly said, typed by you),
`expected_plate` (compact, e.g. `GJ05AB1234`), `expected_items` (catalog keys such as `brake_pad`, `oil_change`).
Personal voices stay local. Do not share the folder, and do not commit it.

## Run
```bash
cd backend
SARVAM_API_KEY=... PYTHONPATH=. python -X utf8 eval/run_sarvam_eval.py            # both modes, language auto
SARVAM_API_KEY=... PYTHONPATH=. python -X utf8 eval/run_sarvam_eval.py --language gu-IN --modes codemix
```
Each file is sent once per mode through the real provider code (real network, real key). Files over 30 s are skipped, not trimmed.
It prints a table and writes `results/results.csv` (per file, per mode: transcript, error, latency, plate, items, audio hash), `results/summary.md` (overall and per category) and `results/compare.md` (the same recording through each mode, side by side). The script never declares a winner.
The workflow itself was checked against a local fake server (it runs, skips >30 s clips, writes all three files); **no real recording has been evaluated**, so the default mode is unchanged (`codemix`) and no mode is claimed better.

## What is measured
Definitions live in `backend/app/services/metrics.py` and are unit-tested (`test_metrics.py`).
- **WER** - word edit distance / reference words, after normalising case, punctuation and whitespace. Spelling variants of one word still count as errors (this measures text identity, not meaning), so read `compare.md` by eye too.
- **CER** - the same over *grapheme clusters* (a letter plus its vowel signs / virama), spaces ignored, so Devanagari and Gujarati are not inflated by counting every vowel sign. An approximation of an akshara, stated as such.
- **Vehicle-number exact match** - `expected_plate` vs the plate the existing extractor produces from the transcript.
- **Repair extraction** - *items exact* (the set of catalogue keys), item recall, and *details exact* which also requires the right **front/rear** placement when the manifest says `brake_pad:front`.
- **Language-detection accuracy** - `expected_language` vs the language Sarvam reports (primary language only; if you force a language Sarvam may report none, which counts as not detected).
- **Empty / failed rate** - empty transcripts and API errors by code. **Latency** - wall time of the Sarvam call.
A metric with nothing to compare in the manifest prints `n/a`, never 0.

## Organising the recordings
Put clips under `backend/eval/audio/<category>/` (git-ignored) and list them in `manifest.json` with a `category` of
`hindi`, `gujarati`, `hinglish`, `mixed` (code-mixed, e.g. Gujarati + English terms), `registration`, `repair` or `noise`, plus `speaker` and `noise`
(`quiet`, `workshop-fan`, `street`, `engine-running`). `eval/manifest.example.json` shows one of each. The summary is broken down by category, by noise and by speaker, so a mode that wins overall but loses on noise is visible.

## Results sheet (fill in from a real run; leave blank until then)
Date: ____  Tester: ____  Devices/browsers: ____  Key plan/rate limits seen: ____

| Category | Mode | Files | Failed | Empty | WER | CER | Plate exact | Items exact | Details exact | Language | Mean ms | Notes |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Hindi | codemix | | | | | | | | | | | |
| Hindi | transcribe | | | | | | | | | | | |
| Gujarati | codemix | | | | | | | | | | | |
| Gujarati | transcribe | | | | | | | | | | | |
| Hinglish | codemix | | | | | | | | | | | |
| Hinglish | transcribe | | | | | | | | | | | |
| Mixed | codemix | | | | | | | | | | | |
| Mixed | transcribe | | | | | | | | | | | |
| Registration | codemix | | | | | | | | | | | |
| Registration | transcribe | | | | | | | | | | | |
| Repair | codemix | | | | | | | | | | | |
| Repair | transcribe | | | | | | | | | | | |
| Noise | codemix | | | | | | | | | | | |
| Noise | transcribe | | | | | | | | | | | |

Per-speaker and per-noise breakdowns: filter `results.csv` by `speaker` / `noise`.

## Decision notes (write after the run)
- Is `codemix` or `transcribe` better as the default for these speakers? ____ (`transcribe` is a reasonable candidate to test first; set `SARVAM_MODE` only after the numbers support it)
- Did forcing the language beat `unknown`? ____
- Which plates failed and how (digit words, letter names, "double")? ____
- Did keyterms help or cause wrong substitutions (compare with `use_vocabulary=false`)? ____
- Anything to add to `ASR_CONFUSIONS` / `SARVAM_PRIORITY_TERMS`? ____

## Reporting honestly
Quote only numbers from this sheet, with the sample size next to them ("11/14 plates correct on 14 clips, 3 speakers, quiet room").
A percentage from a handful of clips is an anecdote, not an accuracy claim, and no result generalises to other speakers, noise or languages.
