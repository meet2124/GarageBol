# Text-level extraction evaluation (generated)

> **What this is:** the extractor run on typed transcripts in `backend/eval/utterances.json`. A perfect transcript is assumed.
> **What this is NOT:** speech-recognition accuracy. No audio was recorded or transcribed for these numbers. Word error rate (WER) and real
> end-to-end latency are therefore **not measured** (n/a). Real-microphone and noisy-workshop results must be added by the team (see `docs/TESTING.md`).
> **Caveat:** these utterances were written by the developers and the extractor was fixed after early misses were seen (e.g. Gujarati 'change' matching 'chain'). Treat the numbers as an optimistic regression check, not an accuracy claim.

| Metric | Result |
|---|---|
| Utterances | 44 |
| Registration exact match (incl. correctly leaving it unknown) | 44/44 (100%) |
| Vehicle model match (incl. correctly leaving it unknown) | 44/44 (100%) |
| Repair-item set match | 43/44 (98%) |
| Job-draft outcome correct (confirmable with correct data when expected; not confirmable otherwise) | 43/44 (98%) |
| Extraction time per utterance (CPU, text only) | 0.75 ms average |
| Word error rate | n/a (no reference audio) |
| Transcription latency | n/a (no audio engine run) |

## By group (all three of plate, model and items correct)

| Group | Fully correct |
|---|---|
| english | 6/6 |
| hinglish | 6/6 |
| hindi | 5/5 |
| gujarati | 6/6 |
| gujarati-english | 2/2 |
| hindi-english | 2/2 |
| registration | 6/6 |
| noisy-simulated | 1/2 |
| vocabulary | 7/7 |
| plates | 2/2 |

## Misses (kept visible on purpose)

- `noise-01` (noisy-simulated): plate want `GJ05AB1234` got `GJ05AB1234`; model want `Activa` got `Activa`; items want ['brake_pad'] got ['brake_pad', 'brake_problem']
