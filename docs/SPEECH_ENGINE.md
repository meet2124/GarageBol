# Speech engine

GarageBol has **two real recognition paths**. They are not equivalent, and the UI always says which one is active and where the audio goes.

| | Server transcription (default when configured) | Browser speech (explicit choice, or labelled fallback) |
|---|---|---|
| How | `MediaRecorder` → GarageBol backend → **Sarvam Saaras v4** (`POST /api/speech/transcribe`) | Web Speech API in Chrome/Edge |
| Needs | `SARVAM_API_KEY` on the **backend** | Chrome/Edge; internet in Chrome |
| Audio goes to | This app's server, then **Sarvam AI** (a third party) | Your browser vendor's recognizer |
| Live text while speaking | No (shown after upload) | Yes |
| Auto language detection | Yes (`language_code=unknown`) | **No** (a language must be chosen) |
| Keeps the recording for retry | Yes (retry / retry in another language without re-speaking) | No |
| Max length | 30 s per request (recorder stops at 28 s) | Browser-dependent |

**Status, stated plainly**
- *Implemented:* Sarvam provider, validation, error mapping, keyterms, frontend upload flow.
- *Tested:* with a mocked Sarvam HTTP service (unit tests, see `docs/TESTING.md`). An optional live test exists and is skipped unless `SARVAM_API_KEY` is set.
- *Not yet done:* any run against the real Sarvam API from this repository, and any real-microphone test in any language. **No accuracy figure for any language is claimed.**

With no `SARVAM_API_KEY` the app still starts and works: the Speak page says Sarvam is unavailable (and why), and offers browser speech, clearly labelled. There is **no silent fallback**: a request to `POST /api/speech/transcribe` while `SPEECH_PROVIDER=sarvam` and no key is set fails with `missing_api_key`; it never quietly uses Whisper or another engine.

## Architecture
```
backend/app/speech/
  base.py        SpeechProvider protocol, ProviderInfo, errors, language list
  providers.py   BrowserProvider (marker) · LocalWhisperProvider (faster-whisper) · CloudProvider (OpenAI-compatible)
  sarvam.py      SarvamProvider (Saaras v4, REST, pooled httpx client, error mapping)
  service.py     upload + duration validation, provider selection, temp-file handling
backend/app/services/vocabulary.py   hints + *proposed* corrections (one config)
backend/app/routes/speech.py         /api/speech/providers · /transcribe · /corrections · /api/registration/parse
frontend/src/services/
  speech.ts            browser recognition + speech synthesis
  recorder.ts          MediaRecorder capture, level meter, 28 s cap, upload/retry, error-kind mapping
  speechProviders.ts   resolveProvider(): picks the path and explains why
```

### `POST /api/speech/transcribe` (multipart)
Fields: `audio` (file), `language` (`auto` or a code such as `gu-IN`), `provider` (`auto`|`sarvam`|`local-whisper`|`cloud`; `auto` = the server's `SPEECH_PROVIDER`), `use_vocabulary` (default true; false sends no keyterms), `duration_ms` (optional, reported by the recorder), `mode` (optional: `codemix` or `transcribe`, Sarvam only), `utterance_id` (optional, <=64 chars: the browser's id for this recording, echoed back), `client_sha256` (optional: SHA-256 of the recording; the server refuses audio that does not match).
Response: `status` (`ok`), `utterance_id` (echo), `transcript` (exactly as returned), `provider`, `model`, `mode`, `request_id` (the upstream id), `language_requested`, `language_sent` (the `language_code` really sent to the engine), `detected_language` (what the engine reported - null if it reported none; never filled in from the selection), `audio` (integrity facts, below), `language_probability` (**language-ID probability, not word accuracy**; null when the engine does not give one), `confidence` (always **null** - no current engine supplies word accuracy), `duration_ms`, `warnings`, `proposed_corrections`.

Errors are `{"detail": {"code", "message"}}`. Each cause has its own code so the UI can say what really went wrong:

| Code | HTTP | Meaning |
|---|---|---|
| `empty_recording` / `recording_too_short` | 400 | Nothing usable was recorded |
| `unsupported_audio` | 415 | Not webm/ogg/wav/mp4/m4a/mp3/aac |
| `recording_too_large` | 413 | Over `SPEECH_MAX_UPLOAD_BYTES` |
| `upload_corrupted` | 422 | `client_sha256` does not match the bytes received; nothing was sent to the engine |
| `audio_too_long` | 413 | Over 30 s (client-reported, WAV header, or Sarvam's own refusal) |
| `unsupported_language` / `unsupported_mode` | 400 | Not offered |
| `missing_api_key` | 503 | `SARVAM_API_KEY` not set (or still the placeholder) |
| `provider_misconfigured` | 503 | e.g. invalid `SARVAM_MODE` |
| `invalid_api_key` | 502 | Sarvam answered 401/403 |
| `rate_limited` | 429 | Sarvam answered 429 |
| `upstream_unavailable` / `upstream_error` | 503 / 502 | Sarvam 503 / other 5xx |
| `timeout` / `network_error` | 504 / 502 | No answer / could not connect |
| `audio_unreadable` | 422 | Sarvam could not decode the recording |
| `bad_request` | 502 | Sarvam rejected the settings (model/mode/language) |
| `bad_response` | 502 | Reply was not the documented shape - **no transcript is invented** |
| `no_speech_detected` | 422 | Transcription worked; the transcript was empty |
| `no_server_provider` | 503 | `SPEECH_PROVIDER=auto` and nothing is configured |

Four outcomes are kept apart in the UI: (1) *no speech heard* (`no_speech_detected`); (2) *transcription failed* (any code above); (3) *transcript received but extraction failed* - the transcript stays on screen with "Retry reading" and "Edit transcript"; (4) *transcript interpreted* - the editable job preview.
Upstream response bodies are never forwarded or logged, the API key and its header never appear in responses or logs, and audio is written to a temp file deleted in a `finally` block.

## Sarvam Saaras v4 (default engine)

```
SPEECH_PROVIDER=sarvam
SARVAM_API_KEY=<your key from https://dashboard.sarvam.ai>
```
put in a **`.env` file next to `docker-compose.yml`** (git-ignored), then `docker compose up --build`. The key is passed to the backend container only; the frontend container and the browser never receive it, and no `VITE_` variable is used.

| Variable | Default | Meaning |
|---|---|---|
| `SARVAM_API_KEY` | *(empty)* | Secret. Empty/placeholder = Sarvam shown as unavailable |
| `SARVAM_MODEL` | `saaras:v4` | |
| `SARVAM_MODE` | `codemix` | `codemix` (English words stay English, Indic words in native script) or `transcribe`. Per-request override via the `mode` form field |
| `SARVAM_KEYTERMS` | *(empty)* | Extra comma-separated hints, placed first |
| `SARVAM_TIMEOUT_SECONDS` | `30` | |
| `SARVAM_API_URL` | `https://api.sarvam.ai/speech-to-text` | |
| `SPEECH_MAX_AUDIO_SECONDS` | `30` | Never above 30 (Sarvam's synchronous limit) |

**Language.** What the mechanic picks in the app is what is sent: **Auto → `language_code=unknown`** (Sarvam detects), Hindi → `hi-IN`, Gujarati → `gu-IN`, English → `en-IN`, and so on. No environment variable can override either (an old `SARVAM_LANGUAGE_CODE` is ignored). The card shows all three facts separately - what you chose, what was sent (`language_sent`, under *Technical details*) and what the engine reported - and warns if a forced language disagrees with the engine. When a language is forced, Sarvam may report none and no probability; that is shown as "no language", not replaced by the selection. The probability is **language-ID certainty, not transcription accuracy**, and is labelled that way.

**Audio integrity.** The browser hashes the recording (SHA-256) before upload; the server hashes what it received and the bytes it actually forwards to Sarvam, and returns both in `audio` (`received_sha256`, `sent_sha256`, `sent_matches_received`, container, content type, size). A mismatch with the browser's hash is refused (`upload_corrupted`); the card shows "verified" only when every hash matches. The file is forwarded untouched: no conversion, resampling or trimming. WebM/Ogg/MP4 sample rate and channels **cannot be read server-side** (no decoder is shipped), so only WAV uploads report them (`audio.wav`); for browser recordings the card shows the *capture* settings the browser reports (e.g. 48000 Hz mono) and says the encoded file's rate is not verified.

**One reply per recording.** Every recording gets an id that travels with the audio and comes back as `utterance_id`; the browser only applies a reply to the recording it belongs to.

How a request is made: `POST` multipart to the endpoint with header `api-subscription-key` and form fields `file`, `model`, `mode`, `language_code` and `keyterms` (a JSON array string). One pooled `httpx` client is reused and closed on shutdown; the blocking call runs in a worker thread so it never stalls the API.

**Length limit.** Sarvam's synchronous API takes at most 30 s. The recorder stops at 28 s and says so. The server refuses clips over 30 s *before* uploading when it can know the length: from the recorder's `duration_ms`, or from a WAV header. A WebM/Ogg/MP4 clip sent by another client cannot be measured without a decoder (none is shipped), so for those Sarvam's own "duration exceeds 30 seconds" refusal is mapped to the same clear `audio_too_long` error. Nothing is truncated, re-encoded or silently trimmed.

**Keyterms** are recognition *hints* (Saaras v4 only: max 50 terms, 64 characters each). The list is built in `services/vocabulary.py` (`sarvam_keyterms`): your `SARVAM_KEYTERMS`, then the workshop priority list (Activa, Jupiter, Splendor, Shine, Access, Dio, Passion, Apache, Pulsar, brake, clutch, engine oil, gear oil, chain, tyre, puncture, battery, carburetor, spark plug, air filter, service, repair, mechanic), then catalog terms until the cap. Over-long and duplicate terms are dropped. A hint never adds anything to a job: only words actually spoken and extracted appear in the draft.

**Privacy.** Audio is uploaded to Sarvam AI, a third party. Recordings are not stored by GarageBol beyond the temp file used during the call.

**Languages.** Sarvam documents many Indian languages; GarageBol offers ten and has verified **none** with real speech. See "Languages" below.

## Other providers (all optional)
| Variable | Meaning |
|---|---|
| `SPEECH_PROVIDER` | `sarvam` (default), `auto` (scan sarvam → local → cloud, first usable), `local-whisper`, `cloud`. A named provider that is unusable is an **error**, never a silent switch |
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

### Why Sarvam rather than Whisper by default?
Sarvam is a hosted engine built for Indian languages and code-mixed speech, so there is no model download or CPU load on the demo machine. The trade-off is a third-party dependency and an API key. Whisper and browser speech code are kept and selectable; neither was removed.

## Languages
Offered: Gujarati `gu-IN`, Hindi `hi-IN`, English `en-IN`, Marathi `mr-IN`, Bengali `bn-IN`, Tamil `ta-IN`, Telugu `te-IN`, Kannada `kn-IN`, Malayalam `ml-IN`, Punjabi `pa-IN`.

**"Offered" is not "tested".** No language has been verified with a real microphone yet, with Sarvam or any other engine; `tested_languages` in `/api/speech/providers` is empty on purpose until `docs/MANUAL_TESTS.md` results exist. Specifics:
- Gujarati / Hindi / English have built-in read-back text and keyword extraction (Devanagari, Gujarati script, Latin/Hinglish).
- The other seven languages can be *transcribed*, but the extractor has **no keyword catalog for them**, so only Latin-script words (vehicle numbers, model names like "Activa", English repair terms) are extracted. They read back in English. Anything else must be added by editing the draft.
- Mixed-language speech works only as far as the engine preserves code-switching; the extractor itself handles mixed scripts well (see `SPEECH_EVAL.md`, text-level).

## Vocabulary layer
The structured vocabulary file, the correction memory, the hint policy and the vehicle-number confidence rules are documented in **`docs/VOCABULARY.md`**.

`services/vocabulary.py` is the single place for workshop terms and known mis-hearings (`ASR_CONFUSIONS`). It is used (a) as a priming hint (`prompt_hint` for Whisper `initial_prompt`, `sarvam_keyterms` for Sarvam) and (b) to **propose** fixes. A proposal never changes the transcript: the UI shows the original, the suggestion, and an explicit "Use suggested wording" button; the original stays on screen afterwards.

## Registration numbers
`find_registration` / `parse_registration` normalise spoken plates: English, Hindi and Gujarati digit words (शून्य, एक, ત્રણ…), transliterated English digits (ज़ीरो, वन, ફાઇવ…), Hinglish digits (teen, char, paanch), Devanagari/Gujarati numerals, `double`/`triple`, spoken letter names in script, odd spacing/punctuation. A plate is valid only as `SS DD A{1,3} NNNN` with an RTO state code; otherwise it stays `partial`/`invalid`/`missing` and is shown for editing. Nothing is ever appended, and "O"/"0" are never swapped. Not supported: BH-series plates, military/diplomatic plates.

## Adding a language
1. Add the code to `SUPPORTED_LANGUAGES` (`backend/app/speech/base.py`), the `Language` literal in `schemas/job.py`, and `LANGUAGES` in `frontend/src/services/speech.ts` / `types/index.ts`.
2. For keyword extraction add script patterns and labels to `services/catalog.py` (`CATALOG`, `VEHICLE_MODELS`, `LETTER_NAMES`, digit words) and, for read-back, a column in `services/messages.py`.
3. Add utterances to `backend/eval/utterances.json`, run `python -X utf8 eval/run_eval.py`, and record real-microphone results.

## Testing microphone permissions
Mic access needs `localhost` or HTTPS. In Chrome: click the lock icon → Site settings → Microphone. Deny it once and confirm GarageBol shows "Microphone permission was denied" and never shows "Listening". See `docs/MANUAL_TESTS.md`.

## V2.4: speaking back (text-to-speech)
GarageBol reads the job back to the mechanic. This uses the **browser's own speech synthesis** (`SpeechSynthesis`); no audio or text is sent to a server for it. The code is `frontend/src/services/tts.ts` (a `TtsProvider` interface with one implementation, `BrowserTts`) and `hooks/useTts.ts`; the panel is `components/voice/AssistantPanel.tsx`.

- **Voices are discovered properly:** the list is empty until the browser fires `voiceschanged`, so the service waits for that (and polls briefly) instead of reading the list once at start-up.
- **Language is strict.** Hindi is spoken only by a `hi-*` voice and Gujarati only by a `gu-*` voice. If no Gujarati voice exists GarageBol **does not speak** Gujarati with another voice: it shows the Gujarati text, says plainly that this device has no Gujarati voice, and offers explicit buttons ("Hear it in Hindi / English") instead of guessing. Within a language, offline voices are tried first; if a voice fails to synthesize, other voices *of the same language* are tried before giving up.
- **Status is honest:** `Getting the voice ready…` (the engine has the text but audio has not begun - network voices take a couple of seconds), `Speaking… · <voice name>`, `Paused`, `Finished`, or a stated problem (blocked autoplay: "Press Play"; no voice; failed). A silent engine failure is detected and reported.
- **No overlap, no repeats:** a new read-back cancels the old one; the same read-back is not spoken twice (Replay and Play force it). Controls: Play, Pause, Resume, Stop, Replay; speed and voice per language in Settings; automatic read-back can be switched off.
- **What is said is only what was extracted.** The read-back comes from the backend (`services/messages.py`, `extraction.readback`): vehicle number, vehicle, complaints, requested work. It never invents a plate, complaint or price and never says "saved" until the backend has confirmed the save. Hindi/Gujarati sentences are machine-written templates - **a native speaker has not reviewed them**.
- **Hands-free mode** starts listening again only after the read-back *finished* (`ended`), and a spoken "yes" counts for the vehicle-number check only if the read-back was actually audible.

**Browsers block speech that does not follow a tap.** In a real run the first automatic read-back after a scripted click was refused by the engine (`not-allowed`); GarageBol shows "Your browser needs a tap before it will speak. Press Play". After a real tap the engine accepted it.

## V2.6: Gujarati read-back (server voice)
**Why Gujarati was silent.** Read-backs were spoken only by the browser's `SpeechSynthesis`, which can only use voices installed in the operating system or browser. Many machines (and Chrome on Windows) have no Gujarati voice, so GarageBol correctly refused to read Gujarati with another language's voice and said "No Gujarati voice installed". (On the development machine, Edge does expose Microsoft Gujarati voices; Chrome and other setups may not.) Installing a voice is not a dependable fix for a mechanic's phone, so Gujarati now has a server-side voice.

**Provider.** Sarvam **Bulbul** text-to-speech (a different product from Saaras speech-to-text). Taken from Sarvam's official docs (read 2026-11-29): `POST https://api.sarvam.ai/text-to-speech`, header `api-subscription-key`, JSON body (`text`, `language_code`, `model`, `speaker`, `pace`, `output_audio_codec`, `enable_preprocessing`, ...), response `{"request_id", "audios": [base64 audio]}` (WAV by default). `gu-IN` is supported by `bulbul:v3` and `bulbul:v4-flash`; REST limit 2,500 characters; pace 0.5-2.0. Published price: bulbul:v3 INR 3.00 and v4-flash INR 2.00 per 1,000 characters (pay-as-you-go, excluding GST) - **docs figure, not verified against an invoice**. A typical read-back is about 130 characters (roughly INR 0.4 on v3). Rate limit on pay-as-you-go: 60 requests/minute.

**Configuration** (backend only, same `SARVAM_API_KEY`): `SARVAM_TTS_LANGUAGES=gu-IN` (only these languages are ever sent to Sarvam for speech), `SARVAM_TTS_MODEL=bulbul:v3`, `SARVAM_TTS_SPEAKER=shubh` (Sarvam's documented default for v3; v4-flash has Gujarati personas such as `pooja_gu_conversational` - set model and speaker together), `SARVAM_TTS_TIMEOUT_SECONDS=20`, `SARVAM_TTS_URL`.

**Backend.** `app/speech/tts.py` (service) + `GET /api/speech/tts` (availability, never the key) + `POST /api/speech/synthesize` (`{text, language, pace}` -> `audio/wav`). Text is cleaned (control characters removed, whitespace collapsed; Gujarati script, numerals and symbols untouched) and limited to 600 characters; empty text and any language not in `SARVAM_TTS_LANGUAGES` are refused before any provider call. Errors are mapped to stable codes (`tts_not_configured` 503, `tts_auth`, `tts_quota`, `tts_rate_limited` 429, `tts_timeout` 504, `tts_unreachable`, `tts_rejected`, `tts_failed`, `tts_bad_audio`); the upstream body is never forwarded. The spoken text is never logged. Audio is held in memory only (no temp files); a 16-entry in-memory cache serves an identical Replay without a second paid call (lost on restart).

**Frontend.** `services/tts.ts`: `ServerTts` (fetch WAV -> `<audio>`; loading / speaking / paused / stop; aborts an in-flight request) and `CompositeTts` (routing). Hindi and English still use the browser voices exactly as before. Gujarati uses the server voice unless the mechanic picked a Gujarati device voice in Settings; if the server voice fails and a Gujarati device voice exists, that is tried. With neither, nothing is spoken: the Gujarati text is shown with the reason, and it is never read in a Hindi or English voice. New requests cancel the previous one (no overlap). **Privacy:** Gujarati read-back text (it includes the vehicle number) is sent from this app's server to Sarvam; Settings says so.

**Evidence.** Real audio was generated through the app with the real key: a 127-character Gujarati read-back returned a valid mono 22,050 Hz 16-bit WAV, 10.2 s, in 3.1 s, non-silent. As an objective check, that audio was transcribed with Sarvam Saaras (Gujarati): it detected `gu-IN` and recovered the sentence (including `GJ05AB1234`); the codemix mode writes English words in Latin script, which inflates a character-error figure (43% on that sentence, 23% on a 14-character one), so that figure is not a quality score. **A person has not listened to it** - naturalness, accent and the choice of speaker are unjudged. See `docs/MANUAL_TESTS.md` (T11-T14).
