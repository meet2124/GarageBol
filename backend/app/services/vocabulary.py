"""Workshop vocabulary facade: ONE maintainable place for terms used as ASR hints and for *proposed* transcript fixes.

The data lives in app/data/workshop_vocabulary.json (see workshop_vocabulary.py); the mechanic's own saved corrections
come from correction memory (a SQLite table). Design rules:
  * A vocabulary hint is not permission to change what the customer said. `suggest_corrections` returns PROPOSALS only;
    the original transcript is never modified, and the UI shows the proposal for the mechanic to accept.
  * Hints bias a recogniser, they cannot force it. Nothing here is a guarantee of better recognition.
  * Only workshop terms are ever sent to an external service as hints - never plates, customer names or free text.
"""
import os
import re
from dataclasses import dataclass

from app.services.catalog import BRAND_OF, CATALOG, VEHICLE_MODELS
from app.services.workshop_vocabulary import VOCAB

# Terms engines often mis-hear -> what they probably meant. Edit the JSON file to extend; nothing else hardcodes these.
ASR_CONFUSIONS: dict[str, str] = {c.heard.lower(): c.meant for c in VOCAB.confusions}
_CONFUSION_META = {c.heard.lower(): c for c in VOCAB.confusions}

# Extra spoken terms not in the extraction catalog (kept for ASR hinting only).
EXTRA_TERMS = [t.en for t in VOCAB.terms] + ["tyre replacement", "wheel alignment", "labour charge", "general servicing"]

# Recognition hints for Sarvam `keyterms` (saaras:v4 only: max 50 terms, 64 chars each - checked against Sarvam's REST docs).
SARVAM_MAX_KEYTERMS = 50
SARVAM_MAX_TERM_CHARS = 64
SARVAM_PRIORITY_TERMS = list(VOCAB.keyterm_priority)
# Correction-memory phrases may be sent as hints ONLY in these categories (decided from the vocabulary, never from free text).
HINTABLE_CATEGORIES = {"vehicle", "part", "service", "term"}


@dataclass(frozen=True)
class Correction:
    heard: str
    suggestion: str
    start: int
    end: int
    reason: str = "Common mis-hearing of a workshop term"
    source: str = "builtin"  # builtin (vocabulary file) | memory (the mechanic's own saved correction)
    category: str = "term"
    memory_id: int | None = None


def _ordered(*groups) -> list[str]:
    seen: dict[str, str] = {}
    for g in groups:
        for t in g:
            t = " ".join(str(t).split())
            if t:
                seen.setdefault(t.lower(), t)
    return list(seen.values())


def model_terms() -> list[str]:
    models = list(VEHICLE_MODELS)
    return models + [f"{BRAND_OF[m]} {m}" for m in models if m in BRAND_OF]


def _term_words() -> list[str]:
    out: list[str] = []
    for t in VOCAB.terms:
        out += [t.en, t.hinglish, t.hi, t.gu]
    return out


def hint_terms() -> list[str]:
    """Everything usable as a hint, most useful first (priority terms, then models, then catalog, then the rest)."""
    return _ordered(SARVAM_PRIORITY_TERMS, model_terms(), [c.labels["en"] for c in CATALOG], _term_words(), EXTRA_TERMS)


def is_hintable_phrase(phrase: str) -> bool:
    """A short, plain workshop term: no digits (so never a plate or phone number), at most 3 words, within Sarvam's limit."""
    p = " ".join(phrase.split())
    return bool(p) and len(p) <= SARVAM_MAX_TERM_CHARS and len(p.split()) <= 3 and not any(ch.isdigit() for ch in p)


def memory_hint_terms(memory) -> list[str]:
    """The corrected phrases of the mechanic's ACTIVE saved corrections that may be sent as recognition hints."""
    return [m.corrected for m in memory or [] if m.active and m.category in HINTABLE_CATEGORIES and is_hintable_phrase(m.corrected)]


def sarvam_keyterms(extra: str | None = None, memory=None, custom=None) -> list[str]:
    """Hints for Sarvam: your SARVAM_KEYTERMS, your saved corrections (hintable ones), then the vocabulary - capped to
    Sarvam's limits. Over-long and duplicate terms are dropped. Hints bias recognition; they never add anything to a job."""
    raw = extra if extra is not None else os.getenv("SARVAM_KEYTERMS", "")
    configured = [t.strip() for t in raw.split(",")]
    use_memory = os.getenv("SARVAM_USE_CORRECTION_HINTS", "true").lower() != "false"
    out: list[str] = []
    from app.services.custom_terms import hint_terms as custom_hint_terms  # the mechanic's own plain terms (names only)

    for t in _ordered(configured, custom_hint_terms(custom), memory_hint_terms(memory) if use_memory else [], hint_terms()):
        if len(t) <= SARVAM_MAX_TERM_CHARS:
            out.append(t)
        if len(out) == SARVAM_MAX_KEYTERMS:
            break
    return out


def prompt_hint(max_chars: int = 400) -> str:
    """Short priming text for engines that accept one (e.g. Whisper `initial_prompt`). Biases, never rewrites."""
    out = "Two-wheeler garage job card: " + ", ".join(hint_terms()) + "."
    return out[:max_chars]


def _spans(text: str, low: str, phrase: str, boundary: bool):
    p = phrase.lower()
    if boundary and p.isascii():
        yield from ((m.start(), m.end()) for m in re.finditer(rf"(?<![a-z0-9]){re.escape(p)}(?![a-z0-9])", low))
        return
    start = low.find(p)
    while start != -1:
        yield start, start + len(p)
        start = low.find(p, start + len(p))


def suggest_corrections(transcript: str, memory=None) -> list[Correction]:
    """PROPOSED fixes. The mechanic's saved corrections (`memory`) and the built-in confusions are merged, longest phrase
    first, without overlaps. Nothing is applied: the transcript the caller holds is returned untouched."""
    low = transcript.lower()
    candidates: list[tuple[str, str, str, str, int | None, str]] = []  # heard, fix, source, category, memory_id, reason
    for m in memory or []:
        if m.active and m.original and m.corrected:
            candidates.append((m.original, m.corrected, "memory", m.category, m.id, "You corrected this before"))
    for heard, fix in ASR_CONFUSIONS.items():
        meta = _CONFUSION_META.get(heard)
        candidates.append((heard, fix, "builtin", meta.category if meta else "term", None, "Common mis-hearing of a workshop term"))
    found: list[Correction] = []
    for heard, fix, source, category, mid, reason in sorted(candidates, key=lambda c: (-len(c[0]), c[2] != "memory")):
        for start, end in _spans(transcript, low, heard, boundary=source == "memory"):
            original = transcript[start:end]
            overlaps = any(not (end <= c.start or start >= c.end) for c in found)
            if original != fix and not overlaps:
                found.append(Correction(original, fix, start, end, reason, source, category, mid))
    return sorted(found, key=lambda c: c.start)


def vocabulary_summary(memory=None, custom=None) -> dict:
    """What the app knows and what it would send to the speech engine - shown in Settings for transparency."""
    parts = [c for c in CATALOG if c.kind == "part"]
    services = [c for c in CATALOG if c.kind == "labour"]
    complaints = [c for c in CATALOG if c.kind == "issue"]
    label = lambda c: {"key": c.key, "en": c.labels["en"], "hi": c.labels["hi"], "gu": c.labels["gu"]}  # noqa: E731
    return {
        "version": VOCAB.version, "source": VOCAB.source, "warnings": list(VOCAB.warnings),
        "vehicles": [{"brand": v.brand, "model": v.model} for v in VOCAB.vehicles],
        "parts": [label(c) for c in parts], "services": [label(c) for c in services], "complaints": [label(c) for c in complaints],
        "terms": [{"en": t.en, "hinglish": t.hinglish, "hi": t.hi, "gu": t.gu, "category": t.category} for t in VOCAB.terms],
        "known_mishearings": len(VOCAB.confusions),
        "confusions": [{"heard": c.heard, "meant": c.meant, "lang": c.lang, "category": c.category} for c in VOCAB.confusions],
        "keyterm_limits": {"max_terms": SARVAM_MAX_KEYTERMS, "max_chars": SARVAM_MAX_TERM_CHARS},
        "keyterms_sent_to_sarvam": sarvam_keyterms(memory=memory, custom=custom),
    }
