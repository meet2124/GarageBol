# Demo script (target 2:45, hard limit 3:00)

Setup before recording: `docker compose up --build`, Chrome on http://localhost:3000, mic allowed, language = Hindi, speakers on. Demo data on (the app shows GJ 05 AB 1234 Activa with an old completed job).

| Time | Show | Say / do |
|---|---|---|
| 0:00 | Dashboard | "Small garages run on paper registers. GarageBol lets a mechanic manage jobs just by speaking." |
| 0:15 | Speak page, language chips | "Gujarati, Hindi and English. I'll speak Hinglish." |
| 0:25 | Tap mic, say: **"Activa hai, number GJ 05 AB 1299. Aage ka brake pad change karna hai aur oil change."** | Point at listening state + live words, then the *What I heard* card. |
| 0:55 | Preview + spoken read-back | "It reads the number back digit by digit and shows the same on screen. Nothing is saved yet." |
| 1:10 | Say: **"Aage nahi, peeche ka brake pad."** | Only the brake entry changes to rear; oil change untouched; read back again. |
| 1:35 | Say: **"Haan, sahi hai."** | Job saved → "Job GB-000x saved". Stress: it needed an explicit yes. |
| 1:50 | Open job | Oil ₹350 and brake pad ₹250 came from the *demonstration* price list; add Labour chip ₹150; totals update. A custom item without price shows **Price needed** — we never invent prices. |
| 2:15 | Start work → Mark completed → Estimate & invoice → download PDF | Invoice only unlocks when completed and fully priced. |
| 2:30 | Speak page: say **"Is gaadi mein pichhli baar kya repair hua tha?"** (or open vehicle history) | It answers aloud from saved history. |
| 2:45 | Close on tagline | "GarageBol. Your garage. Just speak." Mention: runs with one command, no API keys. |

Fallbacks if the mic misbehaves: use the *Type instead* box — it runs the same pipeline (say so honestly in the video).
