"""Job persistence + business rules. Routes stay thin; extraction/pricing stay pure."""
import datetime as dt

from fastapi import HTTPException
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.job import Garage, Job, PriceListItem, RepairItem, Vehicle, utcnow
from app.schemas.job import (
    DraftJob, JobCreate, JobOut, JobSummary, JobUpdate, LocalizedText, RepairItemOut, VehicleHistory,
)
from app.services import extraction, messages
from app.services.catalog import CATALOG_BY_KEY
from app.services.pricing import build_estimate, line_total, price_map

GARAGE_ID = 1


def err(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message})


def job_number(job_id: int) -> str:
    return f"GB-{job_id:04d}"


def to_out(job: Job, spoken: LocalizedText | None = None) -> JobOut:
    items = [
        RepairItemOut.model_validate(i).model_copy(update={"line_total": line_total(i.quantity, i.unit_price) if i.kind != "issue" else None})
        for i in job.items
    ]
    return JobOut(
        id=job.id, job_number=job_number(job.id), status=job.status, vehicle_number=job.vehicle.registration,  # type: ignore[arg-type]
        vehicle_model=job.vehicle.model, transcript=job.transcript, notes=job.notes, is_demo=job.is_demo, items=items,
        created_at=job.created_at, updated_at=job.updated_at, completed_at=job.completed_at, spoken_confirmation=spoken,
    )


def to_summary(job: Job) -> JobSummary:
    return JobSummary(
        id=job.id, job_number=job_number(job.id), status=job.status, vehicle_number=job.vehicle.registration,  # type: ignore[arg-type]
        vehicle_model=job.vehicle.model, summary=", ".join(i.name for i in job.items) or "-",
        created_at=job.created_at, is_demo=job.is_demo,
    )


def create_job(db: Session, body: JobCreate, is_demo: bool = False) -> tuple[Job, bool]:
    """Returns (job, created). Re-sending the same client_request_id returns the original job (no duplicate)."""
    existing = db.scalar(select(Job).where(Job.client_request_id == body.client_request_id))
    if existing:
        return existing, False
    if not body.confirmed:
        raise err(422, "not_confirmed", "A job can only be saved after the mechanic explicitly confirms the read-back.")
    draft = body.draft
    issues = extraction.validate(draft)
    blocking = [i for i in issues if i.severity == "blocking"]
    if blocking:
        raise err(422, blocking[0].code, blocking[0].message.en)

    prices = price_map(db, GARAGE_ID)
    try:
        vehicle = db.scalar(select(Vehicle).where(Vehicle.registration == draft.vehicle_number))
        if not vehicle:
            vehicle = Vehicle(registration=draft.vehicle_number, model=draft.vehicle_model)
            db.add(vehicle)
            db.flush()
        elif draft.vehicle_model and not vehicle.model:
            vehicle.model = draft.vehicle_model
        job = Job(
            garage_id=GARAGE_ID, vehicle_id=vehicle.id, client_request_id=body.client_request_id, status="confirmed",
            transcript=draft.transcript, language=draft.language, is_demo=is_demo,
        )
        for n, it in enumerate(draft.items):
            catalog = CATALOG_BY_KEY.get(it.key or "")
            price = it.unit_price
            if price is None and catalog and catalog.price_key and catalog.price_key in prices:
                price = prices[catalog.price_key].unit_price
            job.items.append(RepairItem(
                sort_order=n, name=it.name, kind=it.kind, catalog_key=it.key, placement=it.placement,
                quantity=it.quantity, unit_price=price if it.kind != "issue" else None,
            ))
        db.add(job)
        db.commit()
    except IntegrityError:  # concurrent double-submit raced past the pre-check
        db.rollback()
        existing = db.scalar(select(Job).where(Job.client_request_id == body.client_request_id))
        if existing:
            return existing, False
        raise
    return job, True


def spoken_saved(job: Job) -> LocalizedText:
    return messages.msg("saved", job_number=job_number(job.id), number=extraction.spoken_registration(job.vehicle.registration, "en"))


def get_job(db: Session, job_id: int) -> Job:
    job = db.get(Job, job_id)
    if not job:
        raise err(404, "job_not_found", f"Job {job_id} does not exist.")
    return job


def list_jobs(db: Session, q: str | None, status: str | None, limit: int, offset: int) -> list[Job]:
    stmt = select(Job).join(Vehicle).order_by(Job.created_at.desc(), Job.id.desc())
    if status:
        stmt = stmt.where(Job.status == status)
    if q and q.strip():
        needle = q.strip()
        compact = "".join(ch for ch in needle.upper() if ch.isalnum())
        conds = [Vehicle.model.ilike(f"%{needle}%")]
        if compact:
            conds.append(Vehicle.registration.like(f"%{compact}%"))
        stmt = stmt.where(or_(*conds))
    return list(db.scalars(stmt.limit(limit).offset(offset)).all())


def update_job(db: Session, job: Job, body: JobUpdate) -> Job:
    if job.status == "completed":
        raise err(409, "job_completed", "A completed job can no longer be edited.")
    if body.vehicle_model is not None:
        job.vehicle.model = body.vehicle_model.strip() or None
    if body.notes is not None:
        job.notes = body.notes
    if body.status is not None:
        job.status = body.status
    if body.items is not None:
        by_id = {i.id: i for i in job.items}
        keep: list[RepairItem] = []
        for n, it in enumerate(body.items):
            row = by_id.get(it.id) if it.id else None
            if it.id and not row:
                raise err(422, "unknown_item", f"Repair item {it.id} does not belong to this job.")
            row = row or RepairItem()
            row.sort_order, row.name, row.kind, row.placement = n, it.name, it.kind, it.placement
            row.quantity, row.catalog_key = it.quantity, it.catalog_key
            row.unit_price = None if it.kind == "issue" else it.unit_price
            keep.append(row)
        job.items[:] = keep  # delete-orphan removes anything the client dropped
    job.updated_at = utcnow()
    db.commit()
    return job


def complete_job(db: Session, job: Job) -> Job:
    if job.status == "completed":
        return job
    job.status, job.completed_at, job.updated_at = "completed", utcnow(), utcnow()
    db.commit()
    return job


def vehicle_history(db: Session, registration: str) -> VehicleHistory:
    reg = extraction.find_registration(registration)
    compact = reg.value if reg.status == "ok" else "".join(ch for ch in registration.upper() if ch.isalnum())
    vehicle = db.scalar(select(Vehicle).where(Vehicle.registration == compact))
    if not vehicle:
        raise err(404, "vehicle_not_found", f"No vehicle with registration {registration} has been recorded.")
    jobs = sorted(vehicle.jobs, key=lambda j: (j.created_at, j.id), reverse=True)
    return VehicleHistory(
        registration=vehicle.registration, model=vehicle.model, jobs=[to_out(j) for j in jobs],
        summary=history_summary(vehicle.registration, jobs),
    )


def history_summary(registration: str, jobs: list[Job]) -> LocalizedText:
    spoken = {lang: extraction.spoken_registration(registration, lang) for lang in ("en", "hi", "gu")}
    if not jobs:
        parts = {lang: messages.raw("history_none", lang).format(number=spoken[lang]) for lang in spoken}
        return LocalizedText(**parts)
    last = jobs[0]
    date = last.created_at.strftime("%d %b %Y")
    out = {}
    for lang in spoken:
        names = messages.raw("and", lang).join(i.name for i in last.items) or messages.raw("nothing_recorded", lang)
        out[lang] = messages.raw("history_last", lang).format(date=date, items=names)
    return LocalizedText(**out)


def revenue(db: Session) -> tuple[int | None, int, str | None]:
    """(rupees, jobs, why-not). Real data only: completed, non-demo, fully priced jobs, and only once the garage has replaced the demonstration prices."""
    if db.scalar(select(PriceListItem.id).where(PriceListItem.is_demo.is_(True)).limit(1)):
        return None, 0, "Prices are still the demonstration list. Set your own prices in Settings and revenue from completed jobs will appear here."
    garage = db.get(Garage, GARAGE_ID)
    total, n = 0, 0
    for job in db.scalars(select(Job).where(Job.status == "completed", Job.is_demo.is_(False))).all():
        est = build_estimate(job, garage, False)
        if est.is_final_invoice:
            total, n = total + est.subtotal, n + 1
    return (total, n, None) if n else (None, 0, "No completed, fully priced jobs yet.")


def counts(db: Session) -> dict:
    out: dict = {}
    for s in ("confirmed", "in_progress", "completed"):
        out[s] = len(db.scalars(select(Job.id).where(Job.status == s)).all())
    start = dt.datetime.combine(utcnow().date(), dt.time.min)
    out["today"] = len(db.scalars(select(Job.id).where(Job.created_at >= start)).all())
    out["revenue"], out["revenue_jobs"], out["revenue_note"] = revenue(db)
    return out
