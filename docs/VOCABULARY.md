# Workshop vocabulary, correction memory and vehicle-number intelligence (V2.3)

Honest summary first: **none of this has been measured against real speech.** The vocabulary and hints are *proposals and nudges*; they
cannot force a recogniser to hear correctly, and no accuracy improvement is claimed. What can be claimed is mechanical and tested:
the extraction understands more words, wrong guesses are surfaced instead of hidden, and the mechanic stays in control.

## 1. The vocabulary file
`backend/app/data/workshop_vocabulary.json` - edit it, or point `WORKSHOP_VOCABULARY_FILE` at your own copy (mount it into the backend container).
| Section | What it holds | Used for |
|---|---|---|
| `vehicles` | brand, model, aliases (Latin lower-case, Devanagari, Gujarati, brand-qualified: "honda activa", "tvs jupiter", "royal enfield classic") | **extraction** of the vehicle model; hints |
| `terms` | extra workshop words with English / Hinglish / Hindi / Gujarati forms and a category | hints; suggestion targets |
| `confusions` | known mis-hearings → intended phrase (English, Hindi, Gujarati) | **proposed corrections** (never applied silently) |
| `keyterm_priority` | the terms that must survive the 50-term cap | hints |

Parts, services and complaints come from the extraction catalogue (`services/catalog.py`), which also carries their Hindi/Gujarati read-back
labels and the patterns that recognise them. V2.3 added **brake adjustment**, **puncture repair** and **washing** (work, so they appear under
*Requested work*), and brand-qualified model names. Entries are validated on load: a malformed entry is skipped and reported in
`GET /api/vocabulary` (`warnings`); a broken override file falls back to the packaged one - the app never crashes on vocabulary.
The Hindi and Gujarati variants are a starting list written without native-speaker review or audio testing.

`GET /api/vocabulary` shows everything the app knows and **exactly which hints would be sent to the speech engine**; Settings renders it.

## 2. Recognition hints (Sarvam `keyterms`)
Contract (from Sarvam's REST documentation, checked when the integration was built): `keyterms` is a JSON-array string on `POST /speech-to-text`,
**saaras:v4 only**, at most **50 terms of 64 characters** (any other model returns 400). GarageBol builds the list in `vocabulary.sarvam_keyterms()`:
your `SARVAM_KEYTERMS` → your saved correction phrases that qualify (below) → `keyterm_priority` → models and brand-models → catalogue labels → terms, capped,
de-duplicated, over-long terms dropped. Hints bias recognition; they are **never** added to a job, and **only plain workshop terms are ever sent**
(no vehicle numbers, no names, no sentences). `SARVAM_USE_CORRECTION_HINTS=false` stops saved corrections from being used as hints.
The Whisper `initial_prompt` uses the same ordering (models first) within its 400-character cap.

## 3. Correction memory
**Purpose:** when the mechanic fixes a transcript or accepts a suggested wording, remember the *phrase* so the same mis-hearing is proposed (and handled
visibly) next time.

| Trigger | What is stored |
|---|---|
| *Edit transcript → Re-read* | the changed **phrases** (word-level diff; a wholesale rewrite stores nothing) |
| *Use suggested wording* on a built-in suggestion | that pair (suggestions that already came from memory are not re-saved) |

Stored per correction (SQLite table `corrections`, created automatically; existing data is untouched): the original phrase, the corrected phrase,
language, category (decided **from the vocabulary**, never from free text: vehicle / part / service / complaint / term / other), source, on/off, use count, timestamps.

**Rules that keep it safe**
- *Never silent:* every remembered pair is announced on screen with **Undo**; every use during extraction is announced as an information line
  ("Used your saved correction: “spark plag” → “spark plug”"); the transcript the mechanic sees and the one stored with the job stay exactly as heard.
- *Reversible:* each row can be switched **Off** (kept, ignored) or **forgotten** (deleted); both take effect immediately, including for hints.
- *Private:* phrases of more than 4 words, anything with 3+ digits, plate-like text (even a spoken fragment such as "jee jay zero five"), e-mail/URL-like text and
  no-change edits are **refused** and reported. Only a corrected phrase whose category is vehicle/part/service/term, has no digits and is ≤3 words can ever be a hint;
  a name ("Ramesh bhai") is category `other` and stays on the device.
- *No training:* nothing is sent anywhere to train, fine-tune or adapt a model. It is a local lookup table.
- *Local:* stored in the app's own SQLite volume, like jobs.

API: `GET /api/corrections` · `POST /api/corrections` (accepted suggestions) · `POST /api/corrections/from-edit` · `PATCH /api/corrections/{id}` (`active`) ·
`DELETE /api/corrections/{id}` · `GET /api/vocabulary`.

## 4. Vehicle numbers
A plate is accepted only as `SS DD A{1,3} NNNN` with a real RTO state code; nothing is ever appended, dropped or "fixed", and `O` is never turned into `0`.
Supported inputs include `GJ 05 AB 1234`, `GJ 23 AB 1023`, digit-by-digit English ("zero five…"), Hindi (शून्य पाँच…, ज़ीरो फाइव…), Gujarati (શૂન્ય પાંચ…, ઝીરો ફાઇવ…), Hinglish, `double`/`triple`, and spoken letter names.

V2.3 adds *confidence*:
| Situation | Result |
|---|---|
| The plate was written out as letters + numerals (`GJ 05 AB 1234`, `GJ-05-AB-1234`) | `high` - normal read-back |
| The plate had to be **rebuilt from words** (digit words, letter names, script, a padded single-digit district) | `check` - a warning, and **the Confirm button stays disabled until the mechanic ticks "The vehicle number is correct"**; the tick belongs to that exact number and a different number asks again |
| **Two different valid plates** in one utterance | `ambiguous` - blocking; neither is chosen; the read-back asks which |
| Wrong digit count, unknown state code, quantities ("ten twenty three"), `1O23` | `missing` / `partial` / `invalid` - blocking, never guessed |
| A different plate **plus new work** while a job is open | `conflict` - nothing changes; "start a new job from this" or "keep the current job" |
| A plate **alone** while a job is open | a correction (still flagged `check` if spoken in words) |
| A number the mechanic typed or edited by hand | no check - they wrote it |

A spoken "yes" counts as the check **only if the read-back was spoken aloud** (the number is read digit by digit); with spoken replies off, the tick is still required.

## 5. Evaluation
See `docs/SARVAM_EVAL.md`. The text-level extraction set (`backend/eval/utterances.json`, 44 hand-written utterances incl. the new vocabulary) is a regression check, not an accuracy claim.

## V2.4 additions
- **Workshop Vocabulary page** (sidebar): *My words* (add / edit / remove your own parts, services, vehicle models, with other ways to say them in Hindi, Gujarati, Hinglish), *Built-in words* (read-only), *Corrections & history* (what GarageBol remembered, with an audit trail and **Undo**). Your words are matched when you speak and appear on the job card, where they can still be edited or removed. They are never priced: a price GarageBol does not know stays blank.
- **Audit trail.** Every remembered correction, edit and undo is stored as an event (what changed, when, from what to what). Nothing is deleted silently.
- **No claim that Sarvam was trained.** Corrections and words are used (1) to tidy the text GarageBol receives and (2) as *hints* (`keyterms`, at most 50 terms of at most 64 characters) sent with the next request. Hints are a nudge, not a guarantee.
- Plates, phone numbers, e-mail addresses and whole sentences are refused as corrections or hints (privacy filter).
