# Testing

Four kinds of evidence are kept separate on purpose.

## 1. Automated unit/integration tests (run in CI-style, no audio)
```bash
cd backend && .venv/Scripts/python -m pytest -q      # 107 tests
cd frontend && npm test && npm run build              # 35 tests + production build
```
Backend covers: upload validation (empty, too short, too large, wrong type, bad language), provider selection/unavailability, temp-file cleanup, provider failures (timeout, HTTP error, engine crash, no leaked internals), vocabulary proposals, registration normalisation (English/Hindi/Gujarati/Hinglish digits, letter names, spacing, incomplete/invalid), correction operations ("nahi front nahi rear brake", "oil change bhi add karo", "air filter remove kar do", "labour charge add karo", "number galat hai"), draft lifecycle, unconfirmed-save rejection, duplicate submissions, persistence.
Frontend covers: language selector, provider resolution, mic permission/recording states (mocked recorder), transcription errors + retry with the same recording, retry in another language, proposed corrections (original preserved), registration editing, confirmation, offline/backend failure keeping the draft, restore after refresh, jobs loading/empty/error, demo badges, settings status, theme.
Cloud/local providers are tested with injected fakes; **no real model or cloud call is made**.

## 2. Text-level extraction evaluation (simulated input, not audio)
```bash
cd backend && PYTHONPATH=. python -X utf8 eval/run_eval.py --write   # regenerates docs/SPEECH_EVAL.md
```
35 hand-written transcripts (English, Hinglish, Hindi, Gujarati, Gujarati-English, Hindi-English, plates, vocabulary, text with fillers). Read `SPEECH_EVAL.md` for results **and its caveat**: the set was written by the developers and the extractor was tuned after seeing early misses, so the numbers are an optimistic regression check, not an accuracy claim. WER and latency are `n/a` — no reference audio exists.

## 3. Real-microphone tests — NOT DONE, required from the team
Follow `docs/MANUAL_TESTS.md` in Chrome/Edge for each language you intend to claim, on a phone and a laptop, for both browser speech and (if configured) the server engine. Record: language, device, transcript, whether plate/model/items were right, notes. Only then update `tested_languages` / docs.
Also test: permission denied, no microphone, offline during save, refresh mid-draft, double-tap confirm.

## 4. Noisy-workshop tests — NOT DONE
Record 10–20 utterances next to a running engine/fan/street noise; compare browser vs server engine; compute WER with `wer()` in `eval/run_eval.py` against typed reference transcripts. Nothing in this repo simulates real noise.

## Visual verification actually performed
Pages (dashboard, speak, jobs, job detail, settings) were loaded in Microsoft Edge (headless, Playwright) at 1280×800 and 390×844, light and dark: no console errors and no horizontal overflow; the voice flow with a typed utterance was screenshotted. Real touch devices, screen readers and Safari were **not** tested.
