# Testing

Four kinds of evidence are kept separate on purpose.

## 1. Automated unit/integration tests (run in CI-style, no audio)
```bash
cd backend && .venv/Scripts/python -m pytest -q      # 329 passed, 3 skipped (live Sarvam tests need a key)
cd frontend && npm test && npm run build              # 210 tests + production build
```
Backend covers: upload validation (empty, too short, too large, wrong type, bad language), provider selection/unavailability, temp-file cleanup, provider failures (timeout, HTTP error, engine crash, no leaked internals), vocabulary proposals, registration normalisation (English/Hindi/Gujarati/Hinglish digits, letter names, spacing, incomplete/invalid), correction operations ("nahi front nahi rear brake", "oil change bhi add karo", "air filter remove kar do", "labour charge add karo", "number galat hai"), draft lifecycle, unconfirmed-save rejection, duplicate submissions, persistence.
Frontend covers: language selector, provider resolution, mic permission/recording states (mocked recorder), transcription errors + retry with the same recording, retry in another language, proposed corrections (original preserved), registration editing, confirmation, offline/backend failure keeping the draft, restore after refresh, jobs loading/empty/error, demo badges, settings status, theme.
Cloud/local providers are tested with injected fakes; **no real model or cloud call is made**.

**Sarvam** (`test_sarvam.py`, 36 tests): only the external HTTP service is mocked (`httpx.MockTransport`); the route, validation, temp files, error mapping and extraction run for real. Covered: Hindi / Gujarati / code-mixed success and the exact request sent (URL, `api-subscription-key` header, `file`/`model`/`mode`/`language_code`/`keyterms` fields), `auto` → `unknown`, empty transcript, missing and placeholder key, 403 / 429 / 503 / 500, timeout and network failure, malformed responses, Sarvam's 400s (duration, unreadable, bad settings), empty recording, unsupported MIME, >30 s (client-reported, WAV header, Sarvam's refusal), keyterm limits / disabling / env extras, provider selection and **no silent fallback**, temp-file deletion on success and on each failure, no secret or upstream text in any response, and that the transcript reaches the existing extraction byte-for-byte and nothing is saved without confirmation.
`transcribe.test.ts` drives the real recorder/API client against a stubbed `fetch`: the browser only ever posts to `/api/speech/transcribe` with no credentials, and each error code maps to the right recovery. `sarvam.test.tsx` drives the whole Speak page: default server path, labelled fallback when no key, every visible state, retry of the same recording, extraction failure keeping the transcript, transcript editing, confirm-once / duplicate-tap protection.

**V2.2 regressions** (`test_v22.py`, `stale.test.tsx`, `transcribe.test.ts`) cover the "stale transcript" class of bug:
- *Frontend, page level:* Hindi→Gujarati and Gujarati→Hindi (new text, language and job replace the old; the old one is labelled "previous recording" while the new one is pending and after a failure), unique id per recording, a failure after a success, cancel restoring the earlier text, a cancelled recording's late result, two rapid recordings (hands-free reopen), selected language → recorder → "You chose / engine reported" for Auto, Hindi, Gujarati and English, a forced language that disagrees with the engine, an unknown language code shown raw (never relabelled English), transcript/preview consistency, the different-plate conflict (keep / start new / never merged / never saved), and an uncertain plate staying missing.
- *Frontend, hook level:* the slower of two interpretations and a slow transcription finishing after a newer one never overwrite the newer result.
- *Backend:* `language_code` sent to Sarvam for Auto/hi-IN/gu-IN/en-IN (and an ignored legacy env var), reported language is the engine's, `utterance_id` echo, 12 concurrent recordings never swapping transcripts, byte-identical audio (SHA-256, the bytes are inside the multipart body), corrupted upload refused, container/filename/content type per browser, WAV sample rate read only when real (WebM reported unknown), no conversion, the different-plate conflict, and 25 registration cases (GJ 05 AB 1234, GJ 23 AB 1023 spoken in English/Hindi/Gujarati digit by digit; ambiguous/odd forms never guessed).
- These were mutation-checked: re-introducing the old behaviour (no stale-response guard; or a reply that keeps the old transcript while updating only the language) makes the corresponding tests fail.

**V2.3** (`test_v23.py`, `test_metrics.py`, `v23.test.tsx`, `ui.test.tsx`):
- *Vocabulary:* packaged file valid; a custom file extends the app and bad entries are skipped; a broken file falls back; brand-qualified models; 19 parts/services in English, Hindi, Gujarati and Hinglish; 50/64-character hint limits and ordering; only plain categorised terms become hints; memory hints can be switched off; nothing personal reaches the request sent upstream.
- *Correction memory:* acceptable/refused pairs (plates, partial spoken plates, phone numbers, e-mail, too long, no change), phrase diffs (a rewrite stores nothing), store → use-count → switch off → switch on → forget lifecycle, used by extraction **visibly** with the transcript untouched, used for replies, forgotten = effect gone.
- *Vehicle numbers:* written-out vs rebuilt confidence, two plates = ambiguous = blocked, spoken-plate correction asks for a check, hand-typed number needs none, endpoint reports confidence.
- *Revenue:* absent on the demonstration price list; counted only for completed, fully priced jobs at the garage's own prices.
- *Metrics:* WER/CER (grapheme-level) / language match / item and front-rear detail scoring, including the "empty reference is refused" rule.
- *Frontend, Speak page:* stepper and state badge follow the real stage, waveform shows real levels, Diagnostics collapsed, the vehicle-number gate (button, hook, spoken "yes" with/without spoken read-backs, sticky per number, cleared by hand edit), discard confirmation, job card structure, add-item from vocabulary, memory notes with Undo, remembering never blocks.
- *Frontend, system:* Button/Badge/Stepper, modal focus handling (focus in, Tab trap, Escape, backdrop, focus back), Dashboard revenue/empty/skeleton, Jobs list (one DOM, clear search, aria-pressed filters), Settings memory card.
- *Mutation-checked:* removing the gate from the button, the hook's tap path, or the "read aloud" condition each makes tests fail.
- *Real browser run* (headless Edge, fake microphone, Docker stack, **fake Sarvam**): 28 checks incl. Hindi job, Gujarati consecutive recording, plate conflict, plate gate, memory + Undo leaving no residue, no jobs created, no horizontal overflow at 390 px. This is not a real-speech or real-Sarvam result.

**V2.4** (`test_v24.py`, `tts.test.ts`, `readback.test.tsx`, `vocabulary.test.tsx`):
- *Backend:* custom terms (validation, privacy filter, never priced), correction audit trail + Undo, conversational read-back wording (only extracted facts, no invented plate/price, never "saved" early), language handling.
- *TTS (fake engine that behaves like a browser's):* waits for `voiceschanged`; Hindi/Gujarati never use another language's voice; no Gujarati voice = no speech + message; no overlap; no repeat; Pause/Resume/Stop/Replay; slow "loading" voices are not reported as finished; an engine that never starts is reported failed; same-language voice retry; blocked autoplay is not retried with other voices; clean-up.
- *Frontend:* the read-back panel, the Vocabulary page (add/edit/remove, undo), responsive structure (table from `lg`).
- *Mutation-checked:* re-introducing the old behaviour (reading voices once; ignoring the plate gate) makes the relevant tests fail.
- *Real-browser run (V2.4)* - headless Edge, fake microphone, Docker stack, **fake Sarvam**: 79 checks passed (+2 observations). This proves plumbing and UI only. It used the real browser speech engine: the engine reported `start` for an English offline voice and Pause/Resume/Stop/Replay changed its state, and a Hindi and a Gujarati voice were selected for their own languages. **Nobody listened:** a headless browser has no speakers, so audible speech and its quality are **not verified**. Online (network) Microsoft voices were slow or refused from an automated browser (`synthesis-failed`) in some runs - which is why the same-language retry and the "Getting the voice ready" state exist.

**Optional live test** (skipped without a key; proves key + endpoint + response shape only, using synthetic silence - **not accuracy**):
```bash
cd backend && SARVAM_API_KEY=... .venv/Scripts/python -m pytest app/tests/test_sarvam_live.py -q
```

## 2. Text-level extraction evaluation (simulated input, not audio)
```bash
cd backend && PYTHONPATH=. python -X utf8 eval/run_eval.py --write   # regenerates docs/SPEECH_EVAL.md
```
35 hand-written transcripts (English, Hinglish, Hindi, Gujarati, Gujarati-English, Hindi-English, plates, vocabulary, text with fillers). Read `SPEECH_EVAL.md` for results **and its caveat**: the set was written by the developers and the extractor was tuned after seeing early misses, so the numbers are an optimistic regression check, not an accuracy claim. WER and latency are `n/a` — no reference audio exists.

## 3. Real-microphone tests — NOT DONE, required from the team
For Sarvam use the procedure and sheet in `docs/SARVAM_EVAL.md` (same recordings through `codemix` and `transcribe`, with `backend/eval/run_sarvam_eval.py`). Personal recordings stay in the git-ignored `backend/eval/audio/`.
Follow `docs/MANUAL_TESTS.md` in Chrome/Edge for each language you intend to claim, on a phone and a laptop, for both browser speech and (if configured) the server engine. Record: language, device, transcript, whether plate/model/items were right, notes. Only then update `tested_languages` / docs.
Also test: permission denied, no microphone, offline during save, refresh mid-draft, double-tap confirm.

## 4. Noisy-workshop tests — NOT DONE
Record 10–20 utterances next to a running engine/fan/street noise; compare browser vs server engine; compute WER with `wer()` in `eval/run_eval.py` against typed reference transcripts. Nothing in this repo simulates real noise.

## Visual verification actually performed
Pages (dashboard, speak, jobs, job detail, settings) were loaded in Microsoft Edge (headless, Playwright) at 1280×800 and 390×844, light and dark: no console errors and no horizontal overflow; the voice flow with a typed utterance was screenshotted. Real touch devices, screen readers and Safari were **not** tested.
