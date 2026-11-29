from typing import Literal

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.correction import Correction as CorrectionRow, CorrectionEvent, CustomTerm
from app.schemas.job import Language, UTCDatetime
from app.services import correction_memory, custom_terms, vocabulary
from app.services.job_service import err

router = APIRouter(tags=["corrections"])
Source = Literal["edit", "suggestion", "manual"]


class CorrectionRowOut(BaseModel):
    id: int
    original: str
    corrected: str
    language: str | None
    category: str
    source: str
    active: bool
    use_count: int
    created_at: UTCDatetime
    last_used_at: UTCDatetime


class PairIn(BaseModel):
    original: str = Field(min_length=1, max_length=200)
    corrected: str = Field(min_length=1, max_length=200)


class RememberIn(BaseModel):
    items: list[PairIn] = Field(min_length=1, max_length=10)
    language: Language | None = None
    source: Source = "suggestion"


class FromEditIn(BaseModel):
    original_text: str = Field(max_length=2000)
    corrected_text: str = Field(max_length=2000)
    language: Language | None = None


class SkippedOut(BaseModel):
    original: str
    corrected: str
    reason: str


class RememberOut(BaseModel):
    remembered: list[CorrectionRowOut]
    skipped: list[SkippedOut]


class CorrectionPatch(BaseModel):
    active: bool


def _out(r: CorrectionRow) -> CorrectionRowOut:
    return CorrectionRowOut(
        id=r.id, original=r.original, corrected=r.corrected, language=r.language, category=r.category, source=r.source,
        active=r.active, use_count=r.use_count, created_at=r.created_at, last_used_at=r.last_used_at,
    )


@router.get("/corrections", response_model=list[CorrectionRowOut])
def list_corrections(db: Session = Depends(get_db)):
    return [_out(r) for r in db.scalars(select(CorrectionRow).order_by(CorrectionRow.id.desc())).all()]


@router.post("/corrections", response_model=RememberOut, status_code=201)
def remember(body: RememberIn, db: Session = Depends(get_db)):
    """Save pairs the mechanic confirmed (e.g. accepted vocabulary suggestions). Refused pairs are reported, never silently kept."""
    res = correction_memory.remember(db, [(p.original, p.corrected) for p in body.items], body.language, body.source)
    return RememberOut(remembered=[_out(r) for r in res.remembered], skipped=[SkippedOut(**s) for s in res.skipped])


@router.post("/corrections/from-edit", response_model=RememberOut, status_code=201)
def remember_from_edit(body: FromEditIn, db: Session = Depends(get_db)):
    """The mechanic edited a transcript: remember the changed PHRASES (not the whole sentence). A rewrite remembers nothing."""
    pairs = correction_memory.diff_phrases(body.original_text, body.corrected_text)
    res = correction_memory.remember(db, pairs, body.language, "edit")
    return RememberOut(remembered=[_out(r) for r in res.remembered], skipped=[SkippedOut(**s) for s in res.skipped])


class EventOut(BaseModel):
    id: int
    correction_id: int | None
    action: str
    original: str
    corrected: str
    language: str | None
    category: str
    source: str
    at: UTCDatetime


class FieldEditIn(BaseModel):
    field: Literal["vehicle_model", "item"]
    original: str = Field(min_length=1, max_length=120)
    corrected: str = Field(min_length=1, max_length=120)
    language: Language | None = None


def _event_out(e: CorrectionEvent) -> EventOut:
    return EventOut(id=e.id, correction_id=e.correction_id, action=e.action, original=e.original, corrected=e.corrected, language=e.language,
                    category=e.category, source=e.source, at=e.at)


# NOTE: the /corrections/events routes are registered BEFORE /corrections/{id} so "events" is never parsed as an id.
@router.get("/corrections/events", response_model=list[EventOut])
def audit_trail(limit: int = 100, db: Session = Depends(get_db)):
    """What the mechanic did to their correction memory, newest first. A forgotten correction can be restored from here."""
    rows = db.scalars(select(CorrectionEvent).order_by(CorrectionEvent.id.desc()).limit(max(1, min(limit, 500)))).all()
    return [_event_out(e) for e in rows]


@router.delete("/corrections/events", status_code=204)
def clear_audit_trail(db: Session = Depends(get_db)):
    """Erase the history (not the corrections themselves)."""
    for e in db.scalars(select(CorrectionEvent)).all():
        db.delete(e)
    db.commit()
    return Response(status_code=204)


@router.post("/corrections/events/{event_id}/restore", response_model=CorrectionRowOut, status_code=201)
def restore(event_id: int, db: Session = Depends(get_db)):
    ev = db.get(CorrectionEvent, event_id)
    if not ev:
        raise err(404, "event_not_found", f"History entry {event_id} does not exist.")
    row, why = correction_memory.restore(db, ev)
    if not row:
        raise err(422, "not_restored", why)
    return _out(row)


@router.post("/corrections/field-edit", status_code=201)
def log_field_edit(body: FieldEditIn, db: Session = Depends(get_db)):
    """The mechanic corrected a field on a job card (e.g. the model). Recorded for the audit trail ONLY - it is not a substitution rule."""
    why = correction_memory.personal_details(body.original) or correction_memory.personal_details(body.corrected)
    if why or correction_memory.key(body.original) == correction_memory.key(body.corrected):
        return {"logged": False, "reason": why or "no change"}
    correction_memory.log_event(db, "field_edit", body.original, body.corrected, body.language, "vehicle" if body.field == "vehicle_model" else "other", "edit")
    db.commit()
    return {"logged": True, "reason": ""}


@router.patch("/corrections/{correction_id}", response_model=CorrectionRowOut)
def toggle(correction_id: int, body: CorrectionPatch, db: Session = Depends(get_db)):
    row = db.get(CorrectionRow, correction_id)
    if not row:
        raise err(404, "correction_not_found", f"Correction {correction_id} does not exist.")
    return _out(correction_memory.set_active(db, row, body.active))


@router.delete("/corrections/{correction_id}", status_code=204)
def forget(correction_id: int, db: Session = Depends(get_db)):
    row = db.get(CorrectionRow, correction_id)
    if not row:
        raise err(404, "correction_not_found", f"Correction {correction_id} does not exist.")
    correction_memory.forget(db, row)
    return Response(status_code=204)


# ------------------------------------------------------------------------------------------- the mechanic's own terms
class TermIn(BaseModel):
    category: Literal["vehicle", "part", "service", "complaint"]
    name: str = Field(min_length=1, max_length=120)
    brand: str | None = Field(default=None, max_length=80)
    aliases: list[str] = Field(default_factory=list, max_length=20)


class TermPatch(BaseModel):
    name: str | None = Field(default=None, max_length=120)
    brand: str | None = Field(default=None, max_length=80)
    aliases: list[str] | None = Field(default=None, max_length=20)
    active: bool | None = None


class TermOut(BaseModel):
    id: int
    category: str
    name: str
    brand: str | None
    aliases: list[str]
    active: bool
    created_at: UTCDatetime


def _term_out(t: CustomTerm) -> TermOut:
    return TermOut(id=t.id, category=t.category, name=t.name, brand=t.brand, aliases=custom_terms._out_aliases(t), active=t.active, created_at=t.created_at)


@router.get("/vocabulary/terms", response_model=list[TermOut])
def list_terms(db: Session = Depends(get_db)):
    return [_term_out(t) for t in custom_terms.all_terms(db)]


@router.post("/vocabulary/terms", response_model=TermOut, status_code=201)
def add_term(body: TermIn, db: Session = Depends(get_db)):
    row, why = custom_terms.create(db, body.category, body.name, body.brand, body.aliases)
    if not row:
        raise err(422, "invalid_term", why)
    return _term_out(row)


@router.patch("/vocabulary/terms/{term_id}", response_model=TermOut)
def edit_term(term_id: int, body: TermPatch, db: Session = Depends(get_db)):
    row = db.get(CustomTerm, term_id)
    if not row:
        raise err(404, "term_not_found", f"Term {term_id} does not exist.")
    ok, why = custom_terms.update(db, row, body.name, body.brand, body.aliases, body.active)
    if not ok:
        raise err(422, "invalid_term", why)
    return _term_out(row)


@router.delete("/vocabulary/terms/{term_id}", status_code=204)
def delete_term(term_id: int, db: Session = Depends(get_db)):
    row = db.get(CustomTerm, term_id)
    if not row:
        raise err(404, "term_not_found", f"Term {term_id} does not exist.")
    db.delete(row)
    db.commit()
    return Response(status_code=204)


@router.get("/vocabulary")
def vocabulary_view(db: Session = Depends(get_db)):
    """Everything the app knows about workshop terms, and exactly which hints would be sent to the speech engine."""
    return vocabulary.vocabulary_summary(correction_memory.active(db), custom_terms.active(db))
