# GarageBol V2 — repository audit (before changes)

Baseline commit: `9da8f16`. Audit date: 2026-11-28.

## Baseline test results (recorded before any change)
| Suite | Result |
|---|---|
| Backend `pytest` | 47 passed, 0 failed |
| Frontend `vitest` | 13 passed, 0 failed |
| No existing failures were found. | |

## Existing architecture
- **Backend**: FastAPI + SQLAlchemy 2 + SQLite. Layers: `routes/` → `services/` (extraction, voice_flow, job_service, pricing, pdf) → `models/`. Schemas in `schemas/job.py`.
- **Frontend**: React 19 + Vite + Tailwind 4. State machine in `hooks/useVoiceJob.ts`. Speech in `services/speech.ts`.
- **Deploy**: Docker Compose (Nginx → FastAPI), SQLite on a named volume.
- **Data**: demo jobs are flagged `is_demo` and badged "Demo" in the UI; user-created jobs are never flagged.

## Current speech pipeline
Browser Web Speech API only (`SpeechRecognition` / `webkitSpeechRecognition`) → text → `POST /api/voice/interpret` → deterministic extraction. Audio never reaches the server. Consequences:
- Chrome/Edge only; needs internet; no Firefox; Safari partial.
- Only 3 languages exposed (gu-IN, hi-IN, en-IN). No auto-detect, no code-switching control, no retry-in-another-language.
- No server-side fallback when the browser recognizer is unavailable or poor.
- `voice_provider.py` was an unused marker, not a real provider layer.

## Identified bugs / weaknesses
1. **Registration numbers (root cause of wrong plates):** `DIGIT_WORDS` only contained English words. Hindi/Gujarati digit words (शून्य, एक, દો/બે, ત્રણ…), Devanagari/Gujarati transliterated English digits (ज़ीरो, वन, टू, थ्री, ફાઇવ…), Hinglish digit words (teen, char, paanch…) and "double five" were silently dropped, so the plate regex saw a shorter string and failed. The README already admitted this limitation.
2. Nukta variants (ज़ vs ज) and spelled-out Latin letter names ("jee jay") were not normalised.
3. `Language` was a closed 3-value type in the API schema; other Indian languages would be rejected with 422.
4. The vocabulary was embedded in the extraction catalog only; missing: brake shoe, gear oil, oil filter, carburetor, injector, accelerator/clutch cable, wheel alignment, tyre replacement, labour charge as a spoken item.
5. No way to show the mechanic a *proposed* transcript correction while preserving the original.
6. No structured registration endpoint (state/district/series/number breakdown, original spoken text) for a correction UI.
7. No speech upload validation/limits (there was no upload at all).

## Current UI limitations
- Generic light "white cards + shadow" look; single blue; no design tokens beyond a few colours; light only.
- Voice page is a stacked form; language is a 3-chip row; no provider indicator; no separate original-vs-corrected transcript; extracted fields not visually marked as uncertain.
- Dashboard shows raw stat cards; jobs list has limited filters; settings has no speech provider status or privacy info.
- Navigation: sidebar/bottom bar works but is visually basic.

## Technical risks
- Server-side ASR requires a model or a paid API; neither can be bundled without hurting `docker compose up` reliability. → Optional providers, graceful fallback to browser mode.
- Real accuracy for Gujarati/Hindi on server models cannot be claimed without audio tests, which require real recordings. → We evaluate only what we can actually run (text-level extraction) and label everything else as untested.
- MediaRecorder codecs differ per browser (webm/opus Chrome, mp4 Safari). → Accept several types, send the recorder's real MIME type.
- Microphone access needs HTTPS or localhost.

## Implementation plan (executed in this change set)
1. Backend: multilingual number/letter normalisation; registration service + endpoint; 10-language schema; extended vocabulary config with non-destructive correction proposals; speech provider layer (browser info, optional local faster-whisper, optional OpenAI-compatible cloud) + factory + `/api/speech/*` with validation; tests; text-level evaluation dataset (≥30 utterances).
2. Frontend: design-token system, new shell, redesigned pages (dashboard, voice workspace, jobs, job detail, billing, settings); MediaRecorder recorder + provider-aware speech service; language selector for 10 languages with auto mode; original-vs-proposed transcript; editable registration fields.
3. Tests, Docker verification, docs.
