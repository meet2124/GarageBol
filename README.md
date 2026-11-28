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
| 🗣️ Gujarati · Hindi/Hinglish · Indian English | Language selector; mixed-language sentences; Devanagari and Gujarati script handled |
| ✅ Reliable confirmation | Only a short, clear "yes" (or the Confirm button) saves. Silence, chatter or contradictions never do |
| ✏️ Voice correction | *"Aage nahi, peeche ka brake pad"* changes only that entry; everything else is preserved; read back again |
| 🔎 Service history | *"Is gaadi mein pichhli baar kya repair hua tha?"* → concise spoken answer; searchable job list |
| 🧾 Repairs, parts, estimates, PDF invoices | Quantities, live totals, in-progress/completed, itemised estimate, downloadable PDF |
| 🛟 Honest failure handling | Permission denied, unsupported browser, unclear speech, offline/backend down — draft always kept, typed fallback always available |

Safety rules baked into the code: never guess plate characters · never save unconfirmed drafts · never invent prices (unknown price stays *"Price needed"*) · a final invoice is blocked until the job is completed **and** fully priced.

## Quick start (Docker)

Prerequisite: Docker Desktop (or Docker Engine + Compose v2). **No API keys and no `.env` file are needed.**

```bash
git clone <this-repo-url> garagebol && cd garagebol
docker compose up --build
```

Open **http://localhost:3000**. (API docs: http://localhost:8000/docs.)

- First start seeds a *Sample Garage* with a **demonstration price list** (engine oil ₹350, brake pad ₹250, labour ₹150 … — *demo prices, not market rates*) and two jobs flagged **Demo** so history can be shown. Disable with `SEED_DEMO_DATA=false`.
- Data lives in the `garagebol-data` Docker volume and survives restarts. Reset everything with `docker compose down -v`.
- Use **Chrome or Edge** for voice (see *Voice limitations*). Microphone access works on `localhost`; on any other host it needs HTTPS.

## Architecture

```
Browser (React PWA)                      Docker network
 ├─ Web Speech API: recognition + TTS    ┌────────────┐   /api/*   ┌──────────────────────────┐
 ├─ useVoiceJob state machine  ───────►  │ Nginx :80  │ ─────────► │ FastAPI :8000            │
 └─ draft kept in localStorage           │ (static +  │            │  extraction · voice_flow │
                                         │  proxy)    │            │  pricing · job_service   │
                                         └────────────┘            │  SQLAlchemy ► SQLite     │
                                                                   └───────────┬──────────────┘
                                                                     volume: garagebol-data (/data)
```

Speech recognition and speech synthesis run **in the browser**; the server only receives text. Extraction is **deterministic** (regex + curated catalog) — no LLM and no external service. `services/voice_provider.py` is the seam for plugging in a hosted speech provider later.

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
    voice_provider.py      provider seam (browser-only today)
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

See `.env.example` (placeholders only). Nothing secret is read or stored.

## API

Interactive docs at `/docs`. Main endpoints:

| Method & path | Purpose |
|---|---|
| `GET /api/health` | Liveness + DB check |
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

- Recognition uses the browser's **Web Speech API**. It works in **Chrome and Edge** (desktop and Android); Firefox has no support and Safari is partial. Chrome sends audio to Google's online service, so **internet is needed for recognition** (the text fallback works without it).
- GarageBol does **not** claim perfect multilingual understanding. Accuracy depends on device, accent and noise. Plates are the hardest part — which is why they are validated against real RTO state codes, never "fixed", and always read back.
- Gujarati text-to-speech voices are often missing on desktop. If so, replies are shown in Gujarati on screen and *spoken in English*, and the UI says so.
- Understood by the extractor: a curated set of common two-wheeler models and ~11 repair types (brake, brake pad, oil, spark plug, air filter, chain, tyre/puncture, battery, clutch, headlight, service) in English/Hinglish/Devanagari/Gujarati. Anything else is left out of the draft — you can add custom items on the job screen.
- Spoken digits are only understood as English words ("zero five") or numerals; Hindi/Gujarati digit *words* are not.

## Demo

See [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md) (≤ 3 min), [`docs/MANUAL_TESTS.md`](docs/MANUAL_TESTS.md) for browser checks that cannot be automated, and [`docs/PITCH_DECK_CONTENT.md`](docs/PITCH_DECK_CONTENT.md).

## Screenshots

_To be added by the team after a browser run-through (`docs/screenshots/`). Not yet captured._

## Tests

`pytest` (47 backend tests) and `npm test` (13 frontend tests). The real microphone path can only be verified manually in Chrome/Edge — see `docs/MANUAL_TESTS.md`.
