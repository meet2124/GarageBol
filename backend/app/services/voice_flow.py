"""Orchestrates one spoken turn: new job text, reply to a read-back, or a history question."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.job import Vehicle
from app.schemas.job import DraftJob, InterpretRequest, InterpretResponse, LocalizedText, PreviewResponse
from app.services import extraction, messages
from app.services.job_service import history_summary


def preview(transcript: str | None, draft: DraftJob | None, language: str) -> PreviewResponse:
    reg = None
    if transcript and transcript.strip():
        draft, reg = extraction.build_draft(transcript, language)
    elif draft is None:
        draft = DraftJob(language=language)  # type: ignore[arg-type]
    elif draft.vehicle_number:  # re-validate a hand-edited draft; normalise the plate, never "repair" it
        r = extraction.find_registration(draft.vehicle_number)
        if r.status == "ok":
            draft = draft.model_copy(update={"vehicle_number": r.value})
        reg = r if r.status != "ok" else None
    issues = extraction.validate(draft, reg)
    return PreviewResponse(draft=draft, issues=issues, can_confirm=extraction.can_confirm(issues), speak=extraction.speak_for(draft, issues))


def interpret(db: Session, req: InterpretRequest) -> InterpretResponse:
    text = req.transcript.strip()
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
        p = preview(text, None, req.language)
        return InterpretResponse(intent="draft", draft=p.draft, issues=p.issues, can_confirm=p.can_confirm, speak=p.speak)

    result = extraction.apply_reply(text, req.draft)
    issues = extraction.validate(result.draft, result.reg if result.reg and result.reg.status == "invalid" else None)
    ok = extraction.can_confirm(issues)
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
    blocking = [i for i in issues if i.code == "invalid_registration"]
    speak = blocking[0].message if blocking else messages.msg("unclear")
    return InterpretResponse(intent="unclear", draft=result.draft, issues=issues, can_confirm=ok, speak=speak)


def _updated(readback: LocalizedText) -> LocalizedText:
    return LocalizedText(**{
        lang: messages.raw("updated", lang).format(readback=getattr(readback, lang)) for lang in ("en", "hi", "gu")
    })
