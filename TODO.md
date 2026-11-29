# TODO

## Done (verified)
- [x] FastAPI + SQLAlchemy + SQLite backend; 107 pytest tests pass
- [x] Deterministic extraction (plate, model, repair items, placement), read-back in EN/HI/GU
- [x] Reply handling: confirm / reject / correct / add / remove / history; silence and chatter never confirm
- [x] Idempotent job creation requiring `confirmed=true`
- [x] Jobs list/search/filter, job edit (items, qty, price), complete, vehicle history
- [x] Estimate JSON + PDF, invoice PDF gated on completed + fully priced
- [x] React UI: dashboard, voice page, job detail/repairs, history, estimate/invoice, settings; 35 vitest tests; `npm run build` passes
- [x] Docker: `docker compose up --build` runs; app on :3000; API proxied; DB persisted across container restart (checked via API)

## Pending / needs the team
- [ ] **Manual browser pass with a real microphone** in Chrome/Edge (Hindi, Gujarati, English) — `docs/MANUAL_TESTS.md`
- [x] Visual check at 1280px and 390px done (no horizontal overflow). [ ] Screenshots still to be captured into `docs/screenshots/`
- [x] Public repo created and V1 pushed (https://github.com/meet2124/GarageBol); V2 changes are local until committed/pushed
- [ ] Real-microphone tests per language; noisy-workshop test; real faster-whisper / cloud run (`docs/TESTING.md`)
- [ ] Record the ≤ 3 min YouTube demo (`docs/DEMO_SCRIPT.md`)
- [ ] Build the pitch deck PDF (≤ 30 pages, ≤ 10 MB) from `docs/PITCH_DECK_CONTENT.md`; fill in the team's own market assumptions
- [ ] Verify all links are public; keep them live through 2 Dec 2026; submit by 30 Nov 2026 23:59 IST (manual, one submission per team)

## If time permits (P2)
- [ ] Service worker for offline shell / PWA install prompt
- [x] Optional server-side speech provider layer (local Whisper / cloud) — implemented in `backend/app/speech/`, **not yet run against a real model**
- [ ] Public deployment
