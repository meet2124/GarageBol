# Pitch deck content (8 slides) — export to PDF (≤ 30 pages, ≤ 10 MB, real text, not images)

Rule: no invented statistics, interviews, revenue or partnerships. Anything marked **[ASSUMPTION]** or **[TEAM TO FILL]** must be replaced with a sourced number or left as an honest estimate.

## 1. Title & vision
GarageBol — *Your garage. Just speak.* Team INNO-CREW (Meet Purohit, Hardikkumar Sharma). Vision: every independent mechanic in India keeps a reliable digital record of every job, in their own language, without typing.

## 2. Problem
- Independent two-wheeler garages track jobs on paper registers, slips and memory.
- Hands are busy and dirty; typing on a phone mid-repair is impractical; many are more comfortable in Gujarati/Hindi than in English UIs.
- Consequences: lost repair history, forgotten add-on work, vague verbal estimates. **[TEAM TO FILL: one real example from a mechanic you spoke to — only if it actually happened.]**

## 3. Solution
Voice-first job management: speak the vehicle number and problem → GarageBol extracts, **reads it back**, saves only on an explicit "haan". Correct by voice, add parts and labour, get an itemised estimate and PDF invoice, ask for a vehicle's last repair aloud. Gujarati, Hindi/Hinglish, Indian English.

## 4. Product workflow
Listen → Transcribe → Extract (plate validated, never guessed) → Read back → Confirm / Correct → Save (SQLite) → Parts & labour → Estimate → Invoice PDF. Show 4 screenshots from the working app (Speak, Preview, Job, Invoice).

## 5. Target market & users
- Primary users: independent two-wheeler mechanics and small garage owners in India.
- Addressable market: **[ASSUMPTION — TEAM TO FILL with a cited source]**, e.g. number of two-wheeler workshops in India. Do not publish an unsourced figure; if no source is found, say "to be validated in Round 3 field research".
- Beachhead: Gujarat (team's language/context) → Hindi belt → other regional languages.

## 6. Technology & dependencies (cost / availability risk)
| Dependency | Use | Cost | Risk / mitigation |
|---|---|---|---|
| Browser Web Speech API (Chrome/Edge; Google's online recognizer in Chrome) | Speech-to-text, text-to-speech | Free | Needs internet; browser-dependent quality; no SLA → typed fallback today; pluggable provider (e.g. hosted STT) for later |
| React, Vite, Tailwind, FastAPI, SQLAlchemy, SQLite, ReportLab, Nginx | App stack | Free / open source | Standard, replaceable |
| Docker | Packaging | Free for small teams (Docker Desktop licensing for larger companies) | Plain Compose; runs on any Docker host |
| Hosting (future) | Public deployment | **[ASSUMPTION]** small VPS / free tier | Not required to run the prototype |
No paid API and no secret key is needed to run the prototype.

## 7. Business model & launch strategy  (all assumptions — validate in Round 3)
- Model **[ASSUMPTION]**: free tier for single mechanic; paid garage plan (monthly) adding multi-user, customer WhatsApp/SMS estimates, cloud backup. No pricing figure until validated.
- Launch: pilot with a handful of garages we can reach personally, collect voice samples with consent to improve recognition, iterate; then mechanic-community / parts-dealer referral channels. **[TEAM TO FILL: concrete first 5 garages / city.]**

## 8. Roadmap, risks & future potential
- Next: offline-first PWA, server-side speech provider for noisy workshops, customer notifications, inventory/parts reorder, more repair vocabulary and regional languages.
- Risks: recognition accuracy in noisy garages and with regional accents; browser support; trust/adoption by non-technical users; dependence on third-party speech services. Mitigations: mandatory read-back + confirmation, typed fallback, provider abstraction, in-person pilots.
- Today's honest status: working prototype (Docker, voice flow, persistence, estimates/invoices); no real-world user validation yet.
