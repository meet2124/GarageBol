"""Orchestrates one spoken turn: new job text, reply to a read-back, or a history question."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.job import Vehicle
from app.schemas.job import DraftJob, InterpretRequest, InterpretResponse, Issue, LocalizedText, PreviewResponse
from app.services import correction_memory, custom_terms, extraction, messages
from app.services.job_service import history_summary


def _memory_issues(applied: list[tuple[str, str]]) -> list[Issue]:
    """Every saved correction that influenced extraction is announced, so nothing happens silently."""
    return [Issue(code="memory_correction", severity="warning", message=messages.msg("memory_used", heard=h, meant=m)) for h, m in applied]


def preview(transcript: str | None, draft: DraftJob | None, language: str, memory=None, custom=None) -> PreviewResponse:
    reg = None
    applied: list[tuple[str, str]] = []
    if transcript and transcript.strip():
        text, applied = correction_memory.apply_to_text(transcript, memory)  # extraction input only; the transcript stays as heard
        draft, reg = extraction.build_draft(text, language)
        draft = draft.model_copy(update={"transcript": transcript.strip()})
        draft, _added = custom_terms.augment(draft, text, custom)  # the mechanic's own words; shown on the card like any item
    elif draft is None:
        draft = DraftJob(language=language)  # type: ignore[arg-type]
    elif draft.vehicle_number:  # re-validate a hand-edited draft; normalise the plate, never "repair" it
        r = extraction.find_registration(draft.vehicle_number)
        if r.status == "ok":
            draft = draft.model_copy(update={"vehicle_number": r.value})
        reg = r if r.status != "ok" else None
    issues = extraction.validate(draft, reg) + _memory_issues(applied)
    return PreviewResponse(draft=draft, issues=issues, can_confirm=extraction.can_confirm(issues), speak=extraction.speak_for(draft, issues))


def interpret(db: Session, req: InterpretRequest) -> InterpretResponse:
    text = req.transcript.strip()
    memory = correction_memory.active(db)
    custom = custom_terms.active(db)
    if not text:  # silence is never approval
        return InterpretResponse(intent="unclear", draft=req.draft, speak=messages.msg("unclear"))

    if extraction.is_history_question(text):
        reg = extraction.find_registration(text)
        compact = reg.value if reg.status == "ok" else (req.vehicle_number or (req.draft.vehicle_number if req.draft else None))
        if not compact:
            return InterpretResponse(intent="history", draft=req.draft, speak=messages.msg("history_need_vehicle"))
        vehicle = db.scalar(select(Vehicle).where(Vehicle.registration == compact))
        jobs = sorted(vehicle.jobs, key=lambda j: (j.created_at, j.id), reverse=True) if vehicle else []
        return InterpretResponse(intent="history", draft=req.draft, speak=history_summary(compact, jobs), vehicle_number=compact)

    if req.stage == "idle" or req.draft is None:
        p = preview(text, None, req.language, memory, custom)
        return InterpretResponse(intent="draft", draft=p.draft, issues=p.issues, can_confirm=p.can_confirm, speak=p.speak)

    derived, applied = correction_memory.apply_to_text(text, memory)
    result = extraction.apply_reply(derived, req.draft)
    if custom and result.intent in ("unclear", "update"):
        aug, added = custom_terms.augment(result.draft, derived, custom)
        if added:
            result.draft, result.intent = aug, "update"
    if result.intent == "update":  # keep the mechanic's own words in the transcript trail, not the memory-substituted ones
        result.draft.transcript = (req.draft.transcript + " | " + text).strip(" |")
    needs_reg = result.reg and (result.reg.status in ("invalid", "ambiguous") or (result.reg.status == "ok" and result.reg.confidence == "check"))
    issues = extraction.validate(result.draft, result.reg if needs_reg else None) + _memory_issues(applied)
    ok = extraction.can_confirm(issues)
    if result.intent == "conflict":  # different plate + new work: change NOTHING, ask. `vehicle_number` carries the newly heard plate.
        old, new = req.draft.vehicle_number or "", result.reg.value if result.reg and result.reg.value else ""
        speak = LocalizedText(**{
            lang: messages.raw("plate_conflict", lang).format(old=extraction.spoken_registration(old, lang), new=extraction.spoken_registration(new, lang))
            for lang in ("en", "hi", "gu")
        })
        return InterpretResponse(intent="conflict", draft=req.draft, issues=issues, can_confirm=ok, speak=speak, vehicle_number=new)
    if result.intent == "confirm":
        if not ok:  # "yes" while the draft is still incomplete must not save anything
            return InterpretResponse(intent="unclear", draft=result.draft, issues=issues, can_confirm=False, speak=extraction.speak_for(result.draft, issues))
        return InterpretResponse(intent="confirm", draft=result.draft, issues=issues, can_confirm=True, speak=messages.msg("confirmed_saving"))
    if result.intent == "reject":
        return InterpretResponse(intent="reject", draft=result.draft, issues=issues, can_confirm=ok, speak=messages.msg("rejected"))
    if result.intent == "update":
        spoken = extraction.speak_for(result.draft, issues)
        if ok:
            spoken = _updated(spoken)
        return InterpretResponse(intent="update", draft=result.draft, issues=issues, can_confirm=ok, speak=spoken)
    # unclear (or a plate that failed validation)
    blocking = [i for i in issues if i.code in ("invalid_registration", "ambiguous_registration")]
    speak = blocking[0].message if blocking else messages.msg("unclear")
    return InterpretResponse(intent="unclear", draft=result.draft, issues=issues, can_confirm=ok, speak=speak)


def _updated(readback: LocalizedText) -> LocalizedText:
    return LocalizedText(**{
        lang: messages.raw("updated", lang).format(readback=getattr(readback, lang)) for lang in ("en", "hi", "gu")
    })
