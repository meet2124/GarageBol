"""The mechanic's own workshop vocabulary: custom vehicle models, parts, services and complaints with spoken variants.

What they do: when one of the words (or a variant) is heard, the matching item appears on the job card - visible, editable,
and removable like any other. A custom vehicle model fills in the model if none was recognised. What they never do: invent a
price, change a transcript, or hold personal details (plate-like text, phone numbers, e-mail/URLs are refused).
"""
import json
import re
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.correction import CustomTerm as TermRow
from app.models.job import utcnow
from app.schemas.job import DraftItem, DraftJob
from app.services import correction_memory

CATEGORIES = ("vehicle", "part", "service", "complaint")
KIND = {"part": "part", "service": "labour", "complaint": "issue"}
MAX_NAME, MAX_ALIAS, MAX_ALIASES, MAX_WORDS = 60, 40, 10, 5


@dataclass
class Cleaned:
    category: str
    name: str
    brand: str | None
    aliases: list[str]


def _squash(s: str) -> str:
    return " ".join(s.split())


def validate(category: str, name: str, brand: str | None, aliases: list[str]) -> tuple[Cleaned | None, str]:
    if category not in CATEGORIES:
        return None, f"Category must be one of: {', '.join(CATEGORIES)}."
    n = _squash(name or "")
    if not n:
        return None, "Give the term a name."
    if len(n) > MAX_NAME or len(n.split()) > MAX_WORDS:
        return None, f"A term is at most {MAX_WORDS} words and {MAX_NAME} characters."
    b = _squash(brand or "") or None
    if b and len(b) > 40:
        return None, "The brand is too long."
    seen: dict[str, str] = {}
    for a in aliases or []:
        a = _squash(a)
        if not a:
            continue
        if len(a) > MAX_ALIAS or len(a.split()) > MAX_WORDS:
            return None, f"A spoken variant is at most {MAX_WORDS} words and {MAX_ALIAS} characters."
        seen.setdefault(correction_memory.key(a) or a.lower(), a)
    if len(seen) > MAX_ALIASES:
        return None, f"At most {MAX_ALIASES} spoken variants."
    for text in [n, *(b and [b] or []), *seen.values()]:
        why = correction_memory.personal_details(text)
        if why:
            return None, why
    return Cleaned(category, n, b, list(seen.values())), ""


def _out_aliases(row: TermRow) -> list[str]:
    try:
        v = json.loads(row.aliases or "[]")
        return [a for a in v if isinstance(a, str)]
    except ValueError:
        return []


def create(db: Session, category: str, name: str, brand: str | None, aliases: list[str]) -> tuple[TermRow | None, str]:
    c, why = validate(category, name, brand, aliases)
    if not c:
        return None, why
    key = correction_memory.key(c.name) or c.name.lower()
    if db.scalar(select(TermRow).where(TermRow.category == c.category, TermRow.name_key == key)):
        return None, f"“{c.name}” is already in your {c.category} list."
    row = TermRow(category=c.category, name=c.name, name_key=key, brand=c.brand, aliases=json.dumps(c.aliases, ensure_ascii=False))
    db.add(row)
    db.commit()
    return row, ""


def update(db: Session, row: TermRow, name: str | None, brand: str | None, aliases: list[str] | None, active: bool | None) -> tuple[bool, str]:
    new_name = row.name if name is None else name
    new_brand = row.brand if brand is None else brand
    new_aliases = _out_aliases(row) if aliases is None else aliases
    c, why = validate(row.category, new_name, new_brand, new_aliases)
    if not c:
        return False, why
    key = correction_memory.key(c.name) or c.name.lower()
    clash = db.scalar(select(TermRow).where(TermRow.category == row.category, TermRow.name_key == key, TermRow.id != row.id))
    if clash:
        return False, f"“{c.name}” is already in your {row.category} list."
    row.name, row.name_key, row.brand, row.aliases = c.name, key, c.brand, json.dumps(c.aliases, ensure_ascii=False)
    if active is not None:
        row.active = active
    row.updated_at = utcnow()
    db.commit()
    return True, ""


def all_terms(db: Session) -> list[TermRow]:
    return list(db.scalars(select(TermRow).order_by(TermRow.category, TermRow.name)).all())


def active(db: Session) -> list[TermRow]:
    return [t for t in all_terms(db) if t.active]


def variants(term: TermRow) -> list[str]:
    return [term.name, *_out_aliases(term)]


def _hit(text_low: str, phrase: str) -> bool:
    p = phrase.lower()
    if p.isascii():
        return re.search(rf"(?<![a-z0-9]){re.escape(p)}(?![a-z0-9])", text_low) is not None
    return p in text_low


def augment(draft: DraftJob, text: str, terms) -> tuple[DraftJob, list[str]]:
    """Add what the mechanic's own terms recognise in `text`. Returns (new draft, names added). Nothing is replaced or priced."""
    if not terms:
        return draft, []
    low = text.lower()
    out = draft.model_copy(deep=True)
    added: list[str] = []
    have = {i.name.lower() for i in out.items}
    for t in terms:
        if not t.active or not any(_hit(low, v) for v in variants(t)):
            continue
        if t.category == "vehicle":
            if not out.vehicle_model:
                out.vehicle_model = t.name
                added.append(t.name)
        elif t.name.lower() not in have:
            out.items.append(DraftItem(key=None, name=t.name, kind=KIND[t.category], placement=None, quantity=1, unit_price=None))  # type: ignore[arg-type]
            have.add(t.name.lower())
            added.append(t.name)
    return out, added


def hint_terms(terms) -> list[str]:
    """Plain names only (no aliases, no digits, <=3 words): what may be offered to a speech engine as a hint."""
    from app.services.vocabulary import is_hintable_phrase

    return [t.name for t in terms or [] if t.active and is_hintable_phrase(t.name)]
