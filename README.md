# GarageBol — Your garage. Just speak.

**Team INNO-CREW** (Meet Purohit, Hardikkumar Sharma) · Scaler × Wispr Flow HackOS Round 2 · Build for Bharat 2026 · Theme: Livelihoods & small business

GarageBol is a **voice-first workshop assistant for independent two-wheeler mechanics** in India. A mechanic with oily hands says
*"Activa hai, number GJ 05 AB 1234. Brake problem hai aur oil change karna hai."* — GarageBol writes it down, **reads it back**, and saves the job only after the mechanic says *"Haan, sahi hai."*

## Problem

Small garages run on handwritten registers, paper slips and memory. Typing on a phone with greasy hands is impractical, so repair history gets lost, extra work is forgotten, and customers get unclear estimates.

## Main features

| | |
|---|---|
| 🎙️ Voice job creation | Listen → transcribe → extract → **read back** → explicit confirmation → save (SQLite) |
| 🗣️ 10 languages offered | Gujarati, Hindi/Hinglish, English have full extraction + read-back; Marathi, Bengali, Tamil, Telugu, Kannada, Malayalam, Punjabi are recognition-only. **Offered ≠ tested** — see `docs/SPEECH_ENGINE.md` |
| 🎚️ Two speech paths | **Sarvam Saaras v4** through the backend (default when a key is configured; Auto language, retry-without-re-speaking) or browser speech (explicit choice, or a clearly labelled fallback when no key is set); the UI always shows which is active and where the audio goes |
| 🔢 Plate normalisation | Spoken plates in English, Hindi, Gujarati and Hinglish digits/letters → `GJ 05 AB 1234`; incomplete or invalid plates are shown for editing, never completed |
| 🧠 Workshop vocabulary & correction memory | Editable vocabulary (brands, models, parts, services, Hindi/Gujarati/Hinglish terms) for extraction and hints; your own corrections are remembered as phrases - visibly, undoably, on this device only, never used to train a model. *Not measured against real speech.* See `docs/VOCABULARY.md` |
| 🛡️ Vehicle-number safety | A number rebuilt from spoken words must be ticked as correct before Confirm works; two different plates are never resolved by picking one; a different plate with new work asks before changing anything |
| ✅ Reliable confirmation | Only a short, clear "yes" (or the Confirm button) saves. Silence, chatter or contradictions never do |
| ✏️ Voice correction | *"Aage nahi, peeche ka brake pad"* changes only that entry; everything else is preserved; read back again |
| 🔎 Service history | *"Is gaadi mein pichhli baar kya repair hua tha?"* → concise spoken answer; searchable job list |
| 🧾 Repairs, parts, estimates, PDF invoices | Quantities, live totals, in-progress/completed, itemised estimate, downloadable PDF |
| 🛟 Honest failure handling | Permission denied, unsupported browser, unclear speech, offline/backend down — draft always kept, typed fallback always available |

Safety rules baked into the code: never guess plate characters · never save unconfirmed drafts · never invent prices (unknown price stays *"Price needed"*) · a final invoice is blocked until the job is completed **and** fully priced.

## Quick start (Docker)

Prerequisite: Docker Desktop (or Docker Engine + Compose v2). **The app starts with no API key and no `.env` file** (typed input and browser speech work); a Sarvam key is only needed for the default server speech engine.

```bash
git clone https://github.com/meet2124/GarageBol.git garagebol && cd garagebol
docker compose up --build
```

Open **http://localhost:3000**. (API docs: http://localhost:8000/docs.)

- First start seeds a *Sample Garage* with a **demonstration price list** (engine oil ₹350, brake pad ₹250, labour ₹150 … — *demo prices, not market rates*) and two jobs flagged **Demo** so history can be shown. Disable with `SEED_DEMO_DATA=false`.
- **To use Sarvam Saaras v4 speech:** create a `.env` file next to `docker-compose.yml` containing `SARVAM_API_KEY=<your key>` (key from <https://dashboard.sarvam.ai>), then `docker compose up --build`. `.env` is git-ignored; the key stays in the backend container and never reaches the browser. Details and limits: `docs/SPEECH_ENGINE.md`.
- Data lives in the `garagebol-data` Docker volume and survives restarts. Reset everything with `docker compose down -v`.
- Use **Chrome or Edge** for voice (see *Voice limitations*). Microphone access works on `localhost`; on any other host it needs HTTPS.

## Architecture

```
Browser (React PWA)                      Docker network
 ├─ MediaRecorder (+ Web Speech fallback)┌────────────┐   /api/*   ┌──────────────────────────┐
 ├─ useVoiceJob state machine  ───────►  │ Nginx :80  │ ─────────► │ FastAPI :8000            │
 └─ draft kept in localStorage           │ (static +  │            │  extraction · voice_flow │
                                         │  proxy)    │            │  pricing · job_service   │
                                         └────────────┘            │  SQLAlchemy ► SQLite     │
                                                                   └───────────┬──────────────┘
                                                                     volume: garagebol-data (/data)
```

Speech **synthesis** (read-back) runs in the browser. Speech **recognition** goes browser → GarageBol backend → Sarvam Saaras v4 (the API key lives only on the backend), or runs in the browser's own recognizer when you choose Browser speech. Extraction is **deterministic** (regex + curated catalog) — no LLM. The only external service is the optional speech engine; Whisper and cloud providers are also kept, opt-in.

## Tech stack

React 19 · Vite · TypeScript · Tailwind CSS 4 · Lucide · React Router · Vitest + Testing Library — FastAPI · Pydantic 2 · SQLAlchemy 2 · SQLite · ReportLab (PDF) · Pytest — Docker Compose · Nginx.

## Project structure

```
backend/app
  main.py database.py seed.py
  models/job.py            Garage, Vehicle, Job, RepairItem, PriceListItem
  schemas/job.py           Pydantic request/response models
  routes/                  health.py jobs.py vehicles.py
  services/
    extraction.py          plate parsing, model + repair detection, reply classification, read-back
    catalog.py messages.py repair catalog, vehicle models, EN/HI/GU message templates
    voice_flow.py          one spoken turn: new job | reply to read-back | history question
    job_service.py         persistence + business rules (idempotent create, locking)
    pricing.py pdf.py      totals/estimates, PDF rendering
    registration.py vocabulary.py   plate parsing breakdown, workshop vocabulary + proposed fixes
  speech/                  providers (Sarvam/browser/local Whisper/cloud) + upload validation
  tests/                   47 pytest tests
frontend/src
  hooks/useVoiceJob.ts     the voice journey state machine
  services/speech.ts api.ts
  components/{layout,voice,jobs,dashboard,billing}  pages/  types/  utils/  test/
docker-compose.yml  .env.example  TODO.md  TECHNICAL_NOTES.md  docs/
```

## Local development

```bash
# backend (Python 3.12)
cd backend && python -m venv .venv && .venv/Scripts/activate   # Windows; use bin/activate on macOS/Linux
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8000
pytest -q

# frontend (Node 22+)
cd frontend && npm install
npm run dev        # http://localhost:5173 (proxies /api to :8000)
npm test && npm run build
```

## Environment variables (all optional)

| Variable | Default | Purpose |
|---|---|---|
| `APP_PORT` | `3000` | Host port for the web app |
| `SEED_DEMO_DATA` | `true` | Load two clearly-labelled demo jobs on first start |
| `DATABASE_URL` | `sqlite:////data/garagebol.db` (Docker) | SQLite location |
| `SPEECH_PROVIDER` | `sarvam` | `sarvam`, `auto`, `local-whisper` or `cloud`. A named engine that is unusable is an error, not a silent switch |
| `SARVAM_API_KEY` | empty | Secret, backend only. Empty = Sarvam shown as unavailable |
| `SARVAM_USE_CORRECTION_HINTS`, `WORKSHOP_VOCABULARY_FILE` | `true`, empty | Whether saved corrections (plain workshop terms only) may be sent as hints; optional custom vocabulary file |
| `SARVAM_MODEL`, `SARVAM_MODE`, `SARVAM_KEYTERMS`, `SARVAM_TIMEOUT_SECONDS` | `saaras:v4`, `codemix`, empty, `30` | Sarvam settings (`docs/SPEECH_ENGINE.md`). The language is chosen in the app: Auto sends `unknown` |
| `INSTALL_LOCAL_STT`, `WHISPER_MODEL`, `SPEECH_CLOUD_*` | empty | Optional alternative engines |

See `.env.example` (placeholders only). Nothing secret is read or stored.

## API

Interactive docs at `/docs`. Main endpoints:

| Method & path | Purpose |
|---|---|
| `GET /api/health` | Liveness + DB check |
| `GET /api/speech/providers` · `POST /api/speech/transcribe` · `POST /api/speech/corrections` · `POST /api/registration/parse` | Speech engines, upload transcription, proposed vocabulary fixes, plate parsing |
| `POST /api/jobs/preview` | Transcript → validated draft + issues + read-back text (or re-validate an edited draft) |
| `POST /api/voice/interpret` | One spoken turn: new job, reply to read-back (confirm/reject/correct/add/remove), or history question |
| `POST /api/jobs` | Save a job. **Requires `confirmed: true`** and a unique `client_request_id` (duplicates return the original job, `200`) |
| `GET /api/jobs?q=&status=` | Search by registration, model, status |
| `GET/PATCH /api/jobs/{id}` | Read / edit items, notes, status (completed jobs are locked → `409`) |
| `POST /api/jobs/{id}/complete` | Mark completed |
| `GET /api/jobs/{id}/estimate` · `estimate.pdf` · `invoice.pdf` | Itemised estimate; invoice PDF only when completed and fully priced (`409` otherwise) |
| `GET /api/vehicles/{registration}/history` | Service history + spoken summary |
| `GET/PUT /api/price-list`, `GET/PATCH /api/garage`, `GET /api/stats` | Settings & dashboard |

## Voice limitations (please read)

- Default recognition is **Sarvam Saaras v4** via the backend: audio is uploaded to this app's server and on to Sarvam AI (a third party), so it needs internet and a valid `SARVAM_API_KEY`. Clips are limited to **30 seconds** (the recorder stops at 28 s). Without a key the Speak page says so and offers **browser speech** (Web Speech API; Chrome and Edge, Safari partial, no Firefox; Chrome sends audio to Google's online service), clearly labelled. The text fallback always works.
- GarageBol does **not** claim perfect multilingual understanding. Accuracy depends on device, accent and noise. Plates are the hardest part — which is why they are validated against real RTO state codes, never "fixed", and always read back.
- Gujarati text-to-speech voices are often missing on desktop. If so, replies are shown in Gujarati on screen and *spoken in English*, and the UI says so.
- Understood by the extractor: a curated set of common two-wheeler models and ~11 repair types (brake, brake pad, oil, spark plug, air filter, chain, tyre/puncture, battery, clutch, headlight, service) in English/Hinglish/Devanagari/Gujarati. Anything else is left out of the draft — you can add custom items on the job screen.
- Plates: English/Hindi/Gujarati/Hinglish digit words and numerals are normalised; BH-series plates are not supported.
- **Not yet verified:** the Sarvam integration is implemented and unit-tested against a *mocked* Sarvam service only; it has not been run against the real Sarvam API from this repository, and **no language has had a real-microphone test** (Sarvam, Whisper or browser). Whisper has never been run with a real model here. No transcription accuracy figure is claimed for any language; see `docs/SARVAM_EVAL.md` for how to measure it.

## Demo

See [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md) (≤ 3 min), [`docs/MANUAL_TESTS.md`](docs/MANUAL_TESTS.md) for browser checks that cannot be automated, and [`docs/PITCH_DECK_CONTENT.md`](docs/PITCH_DECK_CONTENT.md).

## Screenshots

_To be added by the team after a browser run-through (`docs/screenshots/`). Not yet captured._

## Tests

`pytest` (266 backend tests + 3 optional live Sarvam tests that skip without a key) and `npm test` (117 frontend tests); a 35-utterance text-level extraction check lives in `backend/eval/` (results: `docs/SPEECH_EVAL.md`, with caveats). See `docs/TESTING.md`. The real microphone path can only be verified manually in Chrome/Edge — see `docs/MANUAL_TESTS.md`.

## V2.4 in short
GarageBol now speaks the job back (browser speech synthesis, Hindi/Gujarati only with a matching voice), has a Workshop Vocabulary page with correction history and Undo, and a redesigned interface. See `docs/V2_CHANGELOG.md`, `docs/SPEECH_ENGINE.md` and `docs/TESTING.md`. Spoken quality has **not** been listened to by a person yet, and no recognition accuracy is claimed without real recordings.
