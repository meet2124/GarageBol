# V2 changelog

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
