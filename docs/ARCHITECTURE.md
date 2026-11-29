# Architecture (V2)

```
Browser (React 19 PWA)                                   Docker network
 ├─ Speech: browser Web Speech API  ──or──  MediaRecorder     ┌──────────┐  /api/*  ┌────────────────────────────┐
 ├─ useVoiceJob state machine                    upload ───►  │ Nginx :80│ ───────► │ FastAPI :8000              │
 ├─ Design tokens (light/dark), responsive shell               │ static + │          │  routes: jobs, vehicles,   │
 └─ Draft + idempotency key in localStorage                    │ proxy    │          │   speech, health           │
                                                              └──────────┘          │  speech/: providers+service│
                                                                                    │  services/: extraction,    │
                                                                                    │   registration, vocabulary,│
                                                                                    │   voice_flow, job_service, │
                                                                                    │   pricing, pdf             │
                                                                                    │  SQLAlchemy ► SQLite       │
                                                                                    └────────────┬───────────────┘
                                                                                      volume: garagebol-data (/data)
```

## Voice lifecycle
`Record → Transcribe → Extract → Draft → Correct → Read back → Explicit confirm → Save`

| Stage | Where | Guarantee |
|---|---|---|
| Record | browser | "Listening" shown only after the engine reports audio capture started |
| Transcribe | browser recognizer or `/api/speech/transcribe` | Original transcript is kept verbatim; recording kept for retry |
| Extract | `services/extraction.py` (deterministic, no LLM) | Unknown stays unknown; plates validated, never repaired; prices never invented |
| Draft / Correct | `voice_flow.interpret`, `apply_reply` | Corrections update the *same* draft; no job is created |
| Confirm | button or a short spoken "yes" classified server-side | `POST /api/jobs` rejects `confirmed=false` (422) and drafts with blocking issues |
| Save | `job_service.create_job` | Unique `client_request_id` → duplicate/retry returns the original job |

Refresh survives: draft, validation state, request id and the original transcript are in `localStorage`. Network failure during save keeps the draft and offers retry.

## Data
SQLite tables: garage, vehicles, jobs, repair_items, price_list. Integer rupees. Demo rows carry `is_demo` and a "Demo" badge. Completed jobs are locked (409).

## Frontend structure
`components/layout` (shell, tokens-based primitives) · `components/voice` (language picker, mic panel, transcript card) · `components/jobs` · `pages/*` · `hooks/useVoiceJob.ts`, `useSettings.tsx` · `services/{api,speech,recorder,speechProviders}.ts`.
Design tokens live in `src/index.css` (`:root` + dark overrides); Tailwind utilities (`bg-panel`, `text-ink-soft`, `border-line`, `bg-brand`…) map to them, so a theme change touches one file.

## Compatibility
No V1 endpoint was removed or changed incompatibly. `language` now accepts 10 codes (superset of the old 3). `/api/health` keeps `speech_provider` (now the configured default, `"sarvam"`, plus `speech_provider_ready`) and adds `server_speech_providers`. `voice_provider.py` (an unused marker) was replaced by `app/speech/`.
