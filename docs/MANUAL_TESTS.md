# Manual browser tests (cannot be automated: they need a real microphone and speech service)

Use Chrome or Edge at http://localhost:3000. Tick and note date/browser/result.

| # | Scenario | Steps | Expected |
|---|---|---|---|
| 1 | Happy path (Hinglish) | Language Hindi → mic → "Activa hai, number GJ 05 AB 1234. Brake problem hai aur oil change karna hai." | Transcript shown; preview with GJ 05 AB 1234 / Activa / Brake problem + Oil change; read-back spoken; mic re-opens (auto-listen) |
| 2 | Spoken confirmation | Say "Haan, sahi hai." | Job saved, "Job GB-… saved" shown and spoken |
| 3 | Reject | New draft → say "nahi" | "Okay, nothing is saved", draft kept, nothing in Jobs list |
| 4 | Correct one entry | Draft with "aage ka brake pad" + oil → "Aage nahi, peeche ka brake pad" | Brake pad becomes rear, oil unchanged, read back again |
| 5 | Gujarati | Language Gujarati → "આગળનું બ્રેક ચેક કરજો" | Brake problem (front). Note whether a Gujarati TTS voice exists (Settings shows it) |
| 6 | Permission denied | Block the mic in site settings → tap mic | Clear permission message; typed input still works |
| 7 | Silence | Tap mic and say nothing | "I did not hear anything"; draft unchanged; Try again button |
| 8 | Unsupported browser | Open in Firefox | Banner explains recognition is unavailable; typing works |
| 9 | Background chatter | At the confirm step, say a long unrelated sentence | Not treated as yes; asks again |
| 10 | Missing / wrong plate | Say "brake problem hai" / "XX 05 AB 1234" | Confirm disabled; spoken request to repeat; no guessed plate |
| 11 | Refresh before confirm | Create draft → F5 | Draft restored with notice; nothing saved |
| 12 | Refresh after save | Save → F5 → Jobs | Job still listed |
| 13 | Backend down | `docker compose stop backend` → Confirm | Red banner, draft kept; `start backend` → Retry saves exactly one job |
| 14 | Offline | DevTools → Offline → Confirm | Offline message, draft kept |
| 15 | Container restart | `docker compose restart` | All jobs still present |
| 16 | Invoice gate | Job with an unpriced custom part → Complete → Bill | Invoice disabled with reason; set price → invoice PDF downloads |
| 17 | Phone layout | DevTools device mode 390×844 | Bottom nav, no horizontal scroll, 44px+ touch targets |
