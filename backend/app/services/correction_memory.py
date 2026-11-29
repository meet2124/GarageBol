"""Mechanic-controlled correction memory.

What it does:  stores "heard X -> meant Y" pairs the mechanic confirmed (edited transcript, or accepted a vocabulary
               suggestion), then uses them to PROPOSE the same fix next time and - visibly - during extraction.
What it never does: change the transcript silently, train or fine-tune any model, or learn anything personal.
Privacy filters (see `acceptable`): plates, phone-number-like digit runs and long free text are refused, so customer
details are not kept; and only categorised workshop terms can ever be used as recognition hints.
"""
import difflib
import re
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.correction import Correction as CorrectionRow, CorrectionEvent
from app.models.job import utcnow
from app.services import extraction
from app.services.catalog import STATE_CODES
from app.services.vocabulary import SARVAM_MAX_TERM_CHARS

MAX_WORDS = 4  # a "phrase" correction, not a rewritten sentence
_TOKEN = re.compile(r"[A-Za-z0-9ऀ-ॿ઀-૿]+")
_PLATEISH = re.compile(r"[A-Za-z]{2}\s*\d{1,2}\s*[A-Za-z]{1,3}\s*\d{2,4}")
_STATE_THEN_DIGIT = re.compile(r"(?<![A-Z0-9])(?:" + "|".join(sorted(STATE_CODES)) + r")\s*\d")


def words(text: str) -> list[str]:
    return _TOKEN.findall(text)


def key(phrase: str) -> str:
    return " ".join(w.lower() for w in words(phrase))


def personal_details(text: str) -> str | None:
    """Why this text must not be stored/sent as vocabulary (a plate - even a spoken fragment -, a phone number, contact details), else None."""
    spoken_plate_start = _STATE_THEN_DIGIT.search(extraction._plate_text(text))  # "jee jay zero five" -> "GJ 0 5"
    if sum(ch.isdigit() for ch in text) >= 3 or _PLATEISH.search(text) or spoken_plate_start or extraction.find_registration(text).status != "missing":
        return "looks like a vehicle number or phone number - not remembered"
    if "@" in text or "http" in text.lower():
        return "looks like contact details - not remembered"
    return None


def acceptable(original: str, corrected: str) -> tuple[bool, str]:
    """(ok, reason-if-not). Keeps the memory to short workshop phrases and keeps personal details out of it."""
    o, c = " ".join(original.split()), " ".join(corrected.split())
    if not o or not c:
        return False, "empty"
    if key(o) == key(c):
        return False, "no change"
    if len(words(o)) > MAX_WORDS or len(words(c)) > MAX_WORDS or max(len(o), len(c)) > SARVAM_MAX_TERM_CHARS:
        return False, "too long - only short phrases are remembered"
    for t in (o, c):
        why = personal_details(t)
        if why:
            return False, why
    return True, ""


# ---- audit trail ---------------------------------------------------------------------------------------------------
def log_event(db: Session, action: str, original: str, corrected: str, language: str | None = None, category: str = "other",
              source: str = "edit", correction_id: int | None = None) -> CorrectionEvent:
    ev = CorrectionEvent(correction_id=correction_id, action=action, original=original[:80], corrected=corrected[:80], language=language, category=category, source=source)
    db.add(ev)
    return ev


def set_active(db: Session, row: CorrectionRow, active: bool) -> CorrectionRow:
    if row.active != active:
        row.active = active
        log_event(db, "enabled" if active else "disabled", row.original, row.corrected, row.language, row.category, row.source, row.id)
    db.commit()
    return row


def forget(db: Session, row: CorrectionRow) -> None:
    """Delete the rule completely. The audit trail keeps a snapshot so the mechanic can restore it if it was a mistake."""
    log_event(db, "deleted", row.original, row.corrected, row.language, row.category, row.source, row.id)
    db.delete(row)
    db.commit()


def restore(db: Session, ev: CorrectionEvent) -> tuple[CorrectionRow | None, str]:
    if ev.action != "deleted":
        return None, "Only a forgotten correction can be restored."
    res = remember(db, [(ev.original, ev.corrected)], ev.language, ev.source if ev.source in ("edit", "suggestion", "manual") else "manual", _action="restored")
    return (res.remembered[0], "") if res.remembered else (None, res.skipped[0]["reason"] if res.skipped else "Could not restore.")


def categorize(corrected: str) -> str:
    """Decided from the workshop vocabulary, never from free text: a customer's name cannot become a 'term'."""
    if extraction.find_model(corrected):
        return "vehicle"
    items = extraction.find_items(corrected)
    if items:
        from app.services.catalog import CATALOG_BY_KEY

        kind = CATALOG_BY_KEY[items[0].key].kind
        return {"part": "part", "labour": "service", "issue": "complaint"}[kind]
    return "other"


def diff_phrases(original: str, corrected: str) -> list[tuple[str, str]]:
    """Word-level replacements between the engine's text and the mechanic's edit. A wholesale rewrite yields nothing."""
    a, b = words(original), words(corrected)
    if not a or not b:
        return []
    sm = difflib.SequenceMatcher(a=[w.lower() for w in a], b=[w.lower() for w in b], autojunk=False)
    if max(len(a), len(b)) > MAX_WORDS and sm.ratio() < 0.4:  # a long text that is mostly different is a new sentence, not a correction
        return []  # (for a short text the replacement IS the correction: the ratio of 1 word vs 1 word says nothing)
    pairs = []
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "replace":
            pairs.append((" ".join(a[i1:i2]), " ".join(b[j1:j2])))
    return pairs


@dataclass
class RememberResult:
    remembered: list[CorrectionRow]
    skipped: list[dict]


def remember(db: Session, pairs: list[tuple[str, str]], language: str | None, source: str, _action: str = "created") -> RememberResult:
    done: list[CorrectionRow] = []
    skipped: list[dict] = []
    for original, corrected in pairs:
        ok, why = acceptable(original, corrected)
        if not ok:
            skipped.append({"original": original, "corrected": corrected, "reason": why})
            continue
        ok_k, cor_k = key(original), key(corrected)
        row = db.scalar(select(CorrectionRow).where(CorrectionRow.original_key == ok_k, CorrectionRow.corrected_key == cor_k))
        if row:  # the same fix again: count it, and bring it back if the mechanic had switched it off
            row.use_count += 1
            row.active = True
            row.last_used_at = utcnow()
        else:
            row = CorrectionRow(
                original=" ".join(original.split()), corrected=" ".join(corrected.split()), original_key=ok_k, corrected_key=cor_k,
                language=language, category=categorize(corrected), source=source,
            )
            db.add(row)
            db.flush()
            log_event(db, _action, row.original, row.corrected, language, row.category, source, row.id)
        done.append(row)
    db.commit()
    return RememberResult(done, skipped)


def active(db: Session) -> list[CorrectionRow]:
    return list(db.scalars(select(CorrectionRow).where(CorrectionRow.active.is_(True)).order_by(CorrectionRow.id)).all())


def apply_to_text(text: str, memory) -> tuple[str, list[tuple[str, str]]]:
    """Text for EXTRACTION only, with the mechanic's saved fixes applied. The original transcript is never replaced;
    callers surface every applied fix to the mechanic. Returns (derived text, [(heard, meant), ...])."""
    from app.services.vocabulary import suggest_corrections

    own = [m for m in memory or [] if m.active]
    if not own:
        return text, []
    chosen = [c for c in suggest_corrections(text, own) if c.source == "memory"]
    out, applied = text, []
    for c in sorted(chosen, key=lambda c: -c.start):
        out = out[: c.start] + c.suggestion + out[c.end:]
        applied.append((c.heard, c.suggestion))
    return out, list(reversed(applied))
