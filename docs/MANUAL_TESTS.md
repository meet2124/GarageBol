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

## Sarvam server engine (needs a real `SARVAM_API_KEY` and a microphone)
| # | Scenario | Steps | Expected |
|---|---|---|---|
| S1 | Default path | Key set in `.env`, `docker compose up --build`, open Speak | Line under the mic reads "Server transcription · Sarvam saaras:v4 (server)" and names Sarvam AI as a third party |
| S2 | No key | Start with no key | Notice that Sarvam is unavailable and why; "Browser speech is being used instead"; typed input works |
| S3 | Hinglish / Hindi | Language Auto → speak the case-1 sentence | Transcript shown (codemix: English words in Latin script); preview matches; nothing saved until confirm |
| S4 | Gujarati | Language Gujarati or Auto → speak a Gujarati job | Transcript in Gujarati script; note what was and was not extracted |
| S5 | Plate | Speak "GJ zero five AB one two three four" in each language | Plate normalised, or shown for editing - never invented |
| S6 | Over 30 s | Keep speaking past 28 s | Recording stops with a visible note; or a clear "longer than 30 seconds" message |
| S7 | Wrong key | Put a wrong key in `.env`, restart | "The speech service rejected the API key" - not a generic "did not understand" |
| S8 | Transcript kept | Stop `backend` between transcription and interpretation (or force an error) | Transcript stays visible; Retry reading / Edit transcript work |
| S9 | Retry other language | After a bad transcript, "Wrong language?" → pick one | Same recording re-sent, no re-speaking |
| S10 | Key not exposed | DevTools → Network on a transcription | Request goes to `/api/speech/transcribe` only; no `api.sarvam.ai`, no key anywhere |
Record results in `docs/SARVAM_EVAL.md`; do not claim accuracy from these.

## Stale transcript / language (V2.2) - real key and microphone
| # | Scenario | Steps | Expected |
|---|---|---|---|
| L1 | Hindi then Gujarati | Record a Hindi job, then (job still open) record a Gujarati sentence without a plate | While the new one uploads, the old text is dimmed and labelled "previous recording". Afterwards "What I heard" is the Gujarati text and the language line shows Gujarati; the job is *updated*, not duplicated |
| L2 | Second job, different plate | With a job open, record a *new* job with another number | "I heard a different vehicle number…" with both numbers; nothing changes until you pick *Start a new job from this* or *Keep the current job* |
| L3 | Auto | Language Auto, speak Gujarati | Card: "You chose Auto-detect · engine reported Gujarati (gu-IN)"; Technical details: `language_code sent: unknown (auto-detect)` |
| L4 | Forced | Language Hindi, speak Gujarati | Warning that you selected Hindi but the engine reports Gujarati (or "no language"); retry with Auto from "Wrong language?" |
| L5 | Failed new recording | Stop the backend between two recordings | The earlier text stays but is labelled "previous recording"; the error is shown |
| L6 | Integrity | Technical details after a transcription | "Upload integrity: verified - … SHA-256 match" and the browser-reported capture rate |
| L7 | Plates | Say "GJ 23 AB 1023" digit by digit in Hindi, Gujarati, English; then something ambiguous ("ten twenty three") | Clear digits normalise; ambiguous ones leave the number missing and Confirm disabled - never guessed |

## V2.3 - vocabulary, memory, vehicle numbers, UI (real key and microphone)
| # | Scenario | Steps | Expected |
|---|---|---|---|
| V1 | Brand + model | Say "Honda Activa" / "TVS Jupiter" / "Royal Enfield Classic" with a job | The job card shows the brand and model; note any model that was not recognised |
| V2 | New services | Say "brake adjustment", "puncture repair", "washing" in Hindi, Gujarati, Hinglish | They appear under *Requested work* as Services; note which wording failed |
| V3 | Spoken plate | Say a plate digit by digit in each language | "I built this number from spoken words" + a tick box; Confirm disabled until ticked |
| V4 | Written plate | Say it so the engine prints `GJ 05 AB 1234` | No tick needed |
| V5 | Two plates | Say two different plates in one sentence | Blocked, both shown, nothing chosen |
| V6 | Memory | Edit a mis-heard word and re-read; say the same mis-hearing again later | A "Remembered" note with Undo; next time the fix is proposed ("your saved correction"); Settings lists it |
| V7 | Hints disclosure | Settings → Workshop vocabulary & recognition hints | The list matches what you expect; no plate, name or sentence appears |
| V8 | Discard | Tap *Discard draft* | A confirmation dialog; *Keep editing* leaves everything as it was |
| V9 | Dark mode / phone | Settings → Dark; 390 px wide | Everything readable; confirm bar reachable above the bottom navigation; no sideways scroll |
Record outcomes in `docs/SARVAM_EVAL.md`; do not claim accuracy from these.

## V2.4: spoken read-back (needs speakers and a real microphone)
| # | Scenario | Steps | Expected |
|---|---|---|---|
| T1 | Hindi read-back | Language Hindi; say a plate and a job | Panel shows Hindi text; a Hindi voice speaks it; status names the voice |
| T2 | Gujarati read-back | Language Gujarati | Spoken **only** if a Gujarati voice is installed; otherwise Gujarati text, a "no Gujarati voice" note, and no speech |
| T3 | Auto / Hinglish | Auto, then Hinglish speech | Read-back in the language the engine reported; shown in the language line |
| T4 | Controls | Play, Pause, Resume, Stop, Replay | Each does what it says; status follows; no overlapping voices |
| T5 | Blocked autoplay | First read-back in a fresh tab | If silent: "Press Play" appears; Play speaks |
| T6 | Consecutive recordings | Record twice in a row | The second transcript replaces the first; one speech at a time |
| T7 | Plate confirmation | Spoken plate | Confirm stays disabled until the number is checked |
| T8 | Single save | Tap Confirm twice quickly | Exactly one job; "saved" is said only after it appears |
| T9 | Auto read-back off | Settings -> Auto read-back off | Nothing speaks until Play is pressed |
| T10 | Hands-free | Turn on; let it read back | Listening resumes only after the read-back finished |

## V2.6: Gujarati server voice (a person must listen)
| # | Scenario | Steps | Expected |
|---|---|---|---|
| T11 | Gujarati read-back | Language Gujarati, speak or type a job | The read-back is in Gujarati script and is heard in a Gujarati voice; status names "Sarvam Bulbul" |
| T12 | Quality | Listen to 5 different read-backs (numbers, plates, parts) | Intelligible Gujarati; plate and numbers understandable. Record the speaker/model you judged |
| T13 | Controls | Play, Pause, Resume, Stop, Replay; press Replay twice quickly | One voice at a time; Stop silences at once |
| T14 | Failure honesty | Stop the backend key (unset SARVAM_API_KEY) and read back in Gujarati | Gujarati text is shown with a clear reason; nothing is spoken in Hindi/English |
| T15 | Hindi/English unchanged | Hindi and English read-backs | Spoken by browser voices; no request to `/api/speech/synthesize` |
