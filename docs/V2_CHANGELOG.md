# V2 changelog

## V2.3 - speech intelligence + UI/UX redesign
**Speech intelligence** (details: `docs/VOCABULARY.md`)
- Structured, editable **workshop vocabulary** (`app/data/workshop_vocabulary.json`): 19 models with brands (Honda Activa, Hero Splendor, TVS Jupiter/Apache, Bajaj Pulsar, Royal Enfield Classic…), Hindi/Gujarati/Hinglish terms, known mis-hearings; new work items *brake adjustment*, *puncture repair*, *washing*. Validated on load; never crashes the app. `GET /api/vocabulary` shows what is known and exactly which hints are sent.
- **Correction memory** (new SQLite table `corrections`): edits and accepted suggestions are remembered as *phrases*, announced with **Undo**, usable during extraction visibly, switchable Off or forgettable in Settings; plates, phone numbers, long text and names are never used as hints. No training of any model.
- **Vehicle-number intelligence:** confidence (`high` written out / `check` rebuilt from spoken words), `ambiguous` when two different plates are heard, and a **tick-to-confirm gate** for rebuilt numbers (hook-level and button-level, mutation-checked). Previously two plates in one sentence silently took the first.
- Whisper hint ordering fixed (models first; three new catalogue items had pushed "Activa" out of its 400-character cap).
- **Evaluation:** tested metrics module (WER, grapheme-level CER for Indic scripts, language-detection match, item and front/rear detail accuracy); `run_sarvam_eval.py` reports them per mode, category, noise and speaker. Text-level set grown to 44 utterances (43/44, the one known miss kept visible). **No real-audio result exists yet.**

**UI/UX** (details: `docs/DESIGN_SYSTEM.md`)
- Design system: type scale, shadows, on-colour tokens, `Button` sizes/loading, `Badge`, `Field`, `Modal`/`ConfirmDialog`, `Stepper`, `IconButton`.
- **Contrast audit** found real dark-mode failures from V2 (white on the green Confirm button 2.1:1) - fixed; lowest pair is now 4.75:1.
- Shell with grouped navigation; Dashboard with real-only revenue and honest empty states; Jobs as one responsive table/card list with clearable search; **Speak page redesign** (stepper, state badge, real-level waveform, calm transcript card with Diagnostics collapsed, structured job card, read-back above a prominent confirm bar, confirm dialog for discard, undoable memory notes); Settings gains correction memory and vocabulary/hints transparency.
- Tests: backend 184 -> 266 (+3 optional live), frontend 79 -> 117. Verified in real Edge (fake microphone) against the Docker stack: Hindi job, Gujarati consecutive recording, plate conflict, plate-check gate, memory + undo, Auto/literal plate, no horizontal overflow at 390 px - with a fake Sarvam, **not** the real API.

## V2.2 - stale transcript, language and audio-integrity fixes
Root causes found:
1. A voice message spoken while a job was open was treated as a *reply to the read-back*. The reply path updated the language/metadata but **not** the transcript, so "What I heard" kept the previous recording's text next to the new recording's language. It also silently replaced the plate and merged the new work into the old draft.
2. Nothing tied a response to the recording that produced it, and interpretation results were not guarded, so a slow older response could overwrite a newer one (or trigger a save / reopen the mic).
3. `SARVAM_LANGUAGE_CODE` could override **Auto**, so Auto did not strictly send `unknown`. (A manual choice always reached Sarvam.) The card also showed the selected/mapped language, not what the engine returned, and `languageInfo()` fell back to English for unknown codes.
Fixes: one `Heard` value (text + engine metadata + proposals) replaced atomically; a unique utterance id per recording/typed message/retry, checked after every await and echoed by the server; previous text is labelled while a new recording is pending or after it fails; a different plate + new work now asks instead of swapping/merging; Auto is always `unknown` and the env override is gone; the card shows chosen / sent / returned language and labels the probability as language detection; audio SHA-256 verified browser→server→Sarvam, and a corrupted upload is refused.
Tests: backend 143 -> 184, frontend 58 -> 79 (mutation-checked). **Not done:** a real Sarvam call, real-microphone tests, and any decision between `codemix` and `transcribe` (needs your recordings: `docs/SARVAM_EVAL.md`).

## V2.1 - Sarvam Saaras v4 as the default speech engine
- `SarvamProvider` (`backend/app/speech/sarvam.py`): REST `POST /speech-to-text`, model `saaras:v4`, mode `codemix` (or `transcribe`), `language_code=unknown` by default, workshop `keyterms` (<=50 terms, <=64 chars). Key lives on the backend only.
- `SPEECH_PROVIDER` now defaults to `sarvam`. No key = clearly labelled "unavailable" state; **no silent fallback** to Whisper/browser on the server.
- `POST /api/speech/transcribe` extended (not duplicated): `model`, `mode`, `request_id`, `language_probability`, `status`; optional `duration_ms` and `mode` fields; distinct error codes per failure cause.
- 30 s limit enforced (recorder stops at 28 s; server refuses known-long clips before uploading; Sarvam's own refusal mapped).
- Frontend: server upload is the default when usable; "Uploading and transcribing" state; extraction failure keeps the transcript with *Retry reading* / *Edit transcript*; engine, model and language-ID probability shown; confirmation and duplicate-submit guards unchanged.
- `/api/health` now reports the configured default provider and whether it is ready (it used to hard-code `"browser"`).
- Tests: backend 107 -> 143 (+3 optional live), frontend 35 -> 58.
- **Not done:** any run against the real Sarvam API from this repo, any real-microphone test, any accuracy measurement (see `docs/SARVAM_EVAL.md`).

## Speech
- Optional server-side transcription: `POST /api/speech/transcribe` with MediaRecorder capture, validation, timeouts, temp-file cleanup, structured errors.
- Provider layer: Browser (default), Local Whisper (faster-whisper, opt-in), Cloud (OpenAI-compatible, opt-in) + factory logic; works with no keys.
- 10 languages offered; Auto-detect only when a server engine exists; retry in another language re-uses the saved recording.
- Vocabulary layer with **proposed** corrections (original transcript never overwritten).
- UI shows the active engine and where audio goes; confidence is never fabricated.

## Understanding
- Registration: Hindi/Gujarati/Hinglish digit words, transliterated digits, `double/triple`, nukta folding, Latin letter names; `/api/registration/parse` returns parts, problems and the original text. (Root cause of V1 misses: only English digit words were recognised.)
- Catalog: brake shoe, gear oil, oil filter, clutch plate/cable, accelerator cable, chain sprocket, carburetor, injector, wheel alignment, tyre replacement, labour charge; models Access, Classic.
- Fixed: Gujarati "ચેન્જ" (change) was matched as "chain".

## UI
- New token-based design system (light/dark/system), responsive shell with mobile bottom nav and center mic.
- Redesigned dashboard, voice workspace (transcript card, highlighted uncertain fields, complaints vs requested work, registration live validation), jobs list (skeletons, empty states, Demo badges), job detail (vehicle + timeline), settings (speech engine status, theme, privacy).

## Infra
- nginx upload limit raised for recordings; speech env vars in compose; opt-in `INSTALL_LOCAL_STT` build arg; `.env.example` updated (placeholders only).

## Tests
Backend 47 → 107, frontend 13 → 35, plus a 35-utterance text-level evaluation.

## Not done / known limitations
- No real-microphone, noisy-environment or real-Whisper/cloud runs (see `TESTING.md`).
- Seven of the ten languages have recognition only, no keyword catalog or translated read-back.
- Dashboard shows no revenue: payments are not stored, so any figure would be invented.
- No customer name/phone, no auth, no BH-series plates.

## V2.4 - conversational voice assistant + premium UI
**Fixed - "GarageBol does not speak back".** Causes found: speech was started once from the Speak page with voices read before `voiceschanged` (empty list), no distinction between "engine has the text" and "audio started", a failed/blocked utterance reported as finished, and no language-strict voice choice. Replaced by the TTS service described in `SPEECH_ENGINE.md`.
**Added:** `tts.ts`, `useTts`, `AssistantPanel` (Play/Pause/Resume/Stop/Replay, status, voice name, fallback), conversational read-back text, speed/voice/auto-read-back settings, **Workshop Vocabulary** page, custom terms, correction audit trail + Undo, backend `models/correction.py`, `services/custom_terms.py`, `routes/corrections.py`.
**Changed:** navigation is Dashboard / Speak a Job / All Jobs / Workshop Vocabulary / Settings (no Customers); warm off-white workspace with a deep-navy sidebar, white cards and electric-blue actions; Speak page redesigned around one language selector, the mic, the transcript, the job and the read-back panel (technical detail under *Diagnostics*); Jobs is a table from `lg` up and cards below (at 768 px the sidebar leaves too little width for columns - found and fixed in a real-browser run).
**Preserved:** stale-transcript protection, language handling (Auto sends `unknown`; no env override; the engine-reported language is shown), `saaras:v4`, nothing saved until confirmed, one save per confirm, no secrets in the frontend, data and volumes untouched.
**Tests:** backend 295 passed / 3 skipped (live-key tests); frontend 191. A test that fired 12 requests at once through the suite's single shared in-memory SQLite connection crashed or failed in roughly a third of runs; it now uses its own file database (20/20 clean runs afterwards). This was a test-harness defect, not an application one.

## V2.5 - visual refinement (frontend only)
Dashboard, Speak a Job, All Jobs, Workshop Vocabulary and Settings were refined (layout, hierarchy, density, states); no backend, API, speech, validation or data changes. See `DESIGN_SYSTEM.md`. Verified: frontend 191 tests, TypeScript, production build, a real-browser run (headless Edge, fake microphone, fake Sarvam; 79 checks) and a no-overflow check on all five pages at 1920/1440/1024/768/390 px. Screenshots: `docs/screenshots/v25-*.png` (demo data only).

## V2.6 - Gujarati text-to-speech
Cause: browser `SpeechSynthesis` had no Gujarati voice on the user's machine. Added Sarvam Bulbul (`bulbul:v3`, `gu-IN`) behind `POST /api/speech/synthesize` and a composite frontend TTS provider (Gujarati -> server voice, Hindi/English -> browser voices, never a substitute language). Backend 295 -> 329 tests, frontend 191 -> 210. Real audio generated with the real key; **not yet listened to by a person**. Files: `backend/app/speech/tts.py`, `routes/speech.py`, `tests/test_tts.py`, `.env.example`, `docker-compose.yml`, `frontend/src/services/tts.ts`, `services/api.ts`, `types/index.ts`, `pages/SettingsPage.tsx`, `test/ttsServer.test.ts`.
