# Speech engine

GarageBol has **two real recognition paths**. They are not equivalent, and the UI always says which one is active.

| | Browser speech (default) | Server transcription (optional) |
|---|---|---|
| How | Web Speech API in Chrome/Edge | `MediaRecorder` → `POST /api/speech/transcribe` |
| Needs | Chrome/Edge; internet in Chrome | A configured engine (local Whisper or cloud) |
| Audio goes to | Your browser vendor's recognizer | This app's server (and onward only for the cloud engine) |
| Live text while speaking | Yes | No (shown after upload) |
| Auto language detection | **No** (a language must be chosen) | Engine-dependent |
| Keeps the recording for retry | No | Yes (retry / retry in another language without re-speaking) |
| Works with no API key | Yes | Local Whisper: yes (after model download); cloud: needs a key |

With no configuration the app uses browser speech. Choosing **Auto** language while no server engine exists falls back to Hindi/Hinglish and says so.

## Architecture
```
backend/app/speech/
  base.py        SpeechProvider protocol, ProviderInfo, errors, language list
  providers.py   BrowserProvider (marker) · LocalWhisperProvider (faster-whisper) · CloudProvider (OpenAI-compatible)
  service.py     upload validation, provider selection, temp-file handling
backend/app/services/vocabulary.py   hints + *proposed* corrections (one config)
backend/app/routes/speech.py         /api/speech/providers · /transcribe · /corrections · /api/registration/parse
frontend/src/services/
  speech.ts            browser recognition + speech synthesis
  recorder.ts          MediaRecorder capture, level meter, 30 s cap, upload/retry
  speechProviders.ts   resolveProvider(): picks the path and explains why
```

### `POST /api/speech/transcribe` (multipart)
Fields: `audio` (file), `language` (`auto` or a code such as `gu-IN`), `provider` (`auto`|`local-whisper`|`cloud`), `use_vocabulary` (default true).
Response: `transcript` (exactly as returned), `provider`, `language_requested`, `detected_language`, `confidence` (**null unless the engine supplies one — none of the current engines do**), `duration_ms`, `warnings`, `proposed_corrections`.
Errors are `{"detail": {"code", "message"}}`: `empty_recording` 400 · `recording_too_short` 400 · `unsupported_audio` 415 · `recording_too_large` 413 · `unsupported_language` 400 · `no_server_provider`/`provider_unavailable` 503 · `transcription_failed` 502 · `no_speech_detected` 422.
Audio is written to a temp file that is deleted in a `finally` block; audio bytes and transcripts are never logged.

## Configuring providers (all optional)
| Variable | Meaning |
|---|---|
| `SPEECH_PROVIDER` | `auto` (local, then cloud, whichever is available), `local-whisper`, `cloud` |
| `INSTALL_LOCAL_STT=true` | Build arg: installs `faster-whisper` in the backend image |
| `WHISPER_MODEL` | `tiny`, `base`, `small`, … |
| `WHISPER_CACHE` | Where the model is stored (`/data/whisper`, on the persistent volume) |
| `SPEECH_CLOUD_API_KEY`, `SPEECH_CLOUD_BASE_URL`, `SPEECH_CLOUD_MODEL` | Any OpenAI-compatible `/audio/transcriptions` endpoint |
| `SPEECH_MAX_UPLOAD_BYTES`, `SPEECH_TIMEOUT_SECONDS` | Limits |

### Local Whisper — what to expect
```
INSTALL_LOCAL_STT=true WHISPER_MODEL=small docker compose up --build
```
- The model is **not** baked into the image and **never downloaded at startup**; it downloads on the first transcription and is cached on the `garagebol-data` volume. First request is therefore slow and needs internet once.
- Approximate size on disk: tiny ≈ 75 MB, base ≈ 140 MB, small ≈ 460 MB (faster-whisper int8). Plan for roughly 1–2 GB RAM for `small`; CPU-only transcription of a short clip typically takes a few seconds. These are general figures, **not measured on this project**.
- Hindi/Gujarati quality of small Whisper models on noisy workshop speech is **unmeasured here**; larger models are generally better but slower. Test with your own recordings before relying on it.
- **This path has not been run against a real model in this repository's tests.** The adapter is unit-tested with an injected fake model; the real engine needs a manual test (see `docs/TESTING.md`).

### Why not Whisper-by-default?
It would mean a large model download, slower `docker compose up`, and higher RAM for every judge/user. Browser speech has zero setup and live feedback, so it stays the default; the server path is there for noisy rooms, browsers without Web Speech, retry-without-re-speaking, and auto-detect.

## Languages
Offered: Gujarati `gu-IN`, Hindi `hi-IN`, English `en-IN`, Marathi `mr-IN`, Bengali `bn-IN`, Tamil `ta-IN`, Telugu `te-IN`, Kannada `kn-IN`, Malayalam `ml-IN`, Punjabi `pa-IN`.

**"Offered" is not "tested".** No language has been verified with a real microphone yet; `tested_languages` in `/api/speech/providers` is empty on purpose until `docs/MANUAL_TESTS.md` results exist. Specifics:
- Gujarati / Hindi / English have built-in read-back text and keyword extraction (Devanagari, Gujarati script, Latin/Hinglish).
- The other seven languages can be *transcribed*, but the extractor has **no keyword catalog for them**, so only Latin-script words (vehicle numbers, model names like "Activa", English repair terms) are extracted. They read back in English. Anything else must be added by editing the draft.
- Mixed-language speech works only as far as the engine preserves code-switching; the extractor itself handles mixed scripts well (see `SPEECH_EVAL.md`, text-level).

## Vocabulary layer
`services/vocabulary.py` is the single place for workshop terms and known mis-hearings (`ASR_CONFUSIONS`). It is used (a) as a priming hint (`prompt_hint`, e.g. Whisper `initial_prompt`) and (b) to **propose** fixes. A proposal never changes the transcript: the UI shows the original, the suggestion, and an explicit "Use suggested wording" button; the original stays on screen afterwards.

## Registration numbers
`find_registration` / `parse_registration` normalise spoken plates: English, Hindi and Gujarati digit words (शून्य, एक, ત્રણ…), transliterated English digits (ज़ीरो, वन, ફાઇવ…), Hinglish digits (teen, char, paanch), Devanagari/Gujarati numerals, `double`/`triple`, spoken letter names in script, odd spacing/punctuation. A plate is valid only as `SS DD A{1,3} NNNN` with an RTO state code; otherwise it stays `partial`/`invalid`/`missing` and is shown for editing. Nothing is ever appended, and "O"/"0" are never swapped. Not supported: BH-series plates, military/diplomatic plates.

## Adding a language
1. Add the code to `SUPPORTED_LANGUAGES` (`backend/app/speech/base.py`), the `Language` literal in `schemas/job.py`, and `LANGUAGES` in `frontend/src/services/speech.ts` / `types/index.ts`.
2. For keyword extraction add script patterns and labels to `services/catalog.py` (`CATALOG`, `VEHICLE_MODELS`, `LETTER_NAMES`, digit words) and, for read-back, a column in `services/messages.py`.
3. Add utterances to `backend/eval/utterances.json`, run `python -X utf8 eval/run_eval.py`, and record real-microphone results.

## Testing microphone permissions
Mic access needs `localhost` or HTTPS. In Chrome: click the lock icon → Site settings → Microphone. Deny it once and confirm GarageBol shows "Microphone permission was denied" and never shows "Listening". See `docs/MANUAL_TESTS.md`.
