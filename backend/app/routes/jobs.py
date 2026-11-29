from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.job import Garage
from app.schemas.job import (
    Estimate, GarageOut, GarageUpdate, InterpretRequest, InterpretResponse, JobCreate, JobOut, JobSummary,
    JobUpdate, PreviewRequest, PreviewResponse, PriceItemIn, PriceItemOut, Stats,
)
from app.models.job import PriceListItem
from app.services import correction_memory, custom_terms, job_service, pdf, voice_flow
from app.services.job_service import GARAGE_ID, err
from app.services.pricing import build_estimate

router = APIRouter(tags=["jobs"])


@router.post("/jobs/preview", response_model=PreviewResponse)
def preview(body: PreviewRequest, db: Session = Depends(get_db)):
    return voice_flow.preview(body.transcript, body.draft, body.language, correction_memory.active(db), custom_terms.active(db))


@router.post("/voice/interpret", response_model=InterpretResponse)
def interpret(body: InterpretRequest, db: Session = Depends(get_db)):
    return voice_flow.interpret(db, body)


@router.post("/jobs", response_model=JobOut, status_code=201)
def create(body: JobCreate, response: Response, db: Session = Depends(get_db)):
    job, created = job_service.create_job(db, body)
    if not created:
        response.status_code = 200  # duplicate submission: return the original job, create nothing
    return job_service.to_out(job, job_service.spoken_saved(job) if created else None)


@router.get("/jobs", response_model=list[JobSummary])
def list_jobs(q: str | None = None, status: str | None = Query(None, pattern="^(confirmed|in_progress|completed)$"),
              limit: int = Query(100, ge=1, le=500), offset: int = Query(0, ge=0), db: Session = Depends(get_db)):
    return [job_service.to_summary(j) for j in job_service.list_jobs(db, q, status, limit, offset)]


@router.get("/stats", response_model=Stats)
def stats(db: Session = Depends(get_db)):
    return job_service.counts(db)


@router.get("/jobs/{job_id}", response_model=JobOut)
def get_job(job_id: int, db: Session = Depends(get_db)):
    return job_service.to_out(job_service.get_job(db, job_id))


@router.patch("/jobs/{job_id}", response_model=JobOut)
def patch_job(job_id: int, body: JobUpdate, db: Session = Depends(get_db)):
    job = job_service.update_job(db, job_service.get_job(db, job_id), body)
    return job_service.to_out(job)


@router.post("/jobs/{job_id}/complete", response_model=JobOut)
def complete(job_id: int, db: Session = Depends(get_db)):
    return job_service.to_out(job_service.complete_job(db, job_service.get_job(db, job_id)))


def _estimate(db: Session, job_id: int) -> Estimate:
    job = job_service.get_job(db, job_id)
    garage = db.get(Garage, GARAGE_ID)
    demo = bool(db.scalar(select(PriceListItem.id).where(PriceListItem.is_demo.is_(True)).limit(1)))
    return build_estimate(job, garage, demo)


@router.get("/jobs/{job_id}/estimate", response_model=Estimate)
def estimate(job_id: int, db: Session = Depends(get_db)):
    return _estimate(db, job_id)


@router.get("/jobs/{job_id}/estimate.pdf")
def estimate_pdf(job_id: int, db: Session = Depends(get_db)):
    est = _estimate(db, job_id)
    return Response(pdf.render(est, final=False), media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{est.job_number}-estimate.pdf"'})


@router.get("/jobs/{job_id}/invoice.pdf")
def invoice_pdf(job_id: int, db: Session = Depends(get_db)):
    est = _estimate(db, job_id)
    if not est.is_final_invoice:  # never issue a final invoice from an incomplete/unpriced job
        raise err(409, "invoice_blocked", est.blocked_reason or "Invoice not available.")
    return Response(pdf.render(est, final=True), media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{est.job_number}-invoice.pdf"'})


@router.get("/price-list", response_model=list[PriceItemOut])
def price_list(db: Session = Depends(get_db)):
    rows = db.scalars(select(PriceListItem).where(PriceListItem.garage_id == GARAGE_ID).order_by(PriceListItem.kind, PriceListItem.name)).all()
    return [PriceItemOut(key=r.key, name=r.name, kind=r.kind, unit_price=r.unit_price, is_demo=r.is_demo) for r in rows]  # type: ignore[arg-type]


@router.put("/price-list", response_model=PriceItemOut)
def upsert_price(body: PriceItemIn, db: Session = Depends(get_db)):
    row = db.scalar(select(PriceListItem).where(PriceListItem.garage_id == GARAGE_ID, PriceListItem.key == body.key))
    if not row:
        row = PriceListItem(garage_id=GARAGE_ID, key=body.key)
        db.add(row)
    row.name, row.kind, row.unit_price, row.is_demo = body.name, body.kind, body.unit_price, False
    db.commit()
    return PriceItemOut(key=row.key, name=row.name, kind=row.kind, unit_price=row.unit_price, is_demo=row.is_demo)  # type: ignore[arg-type]


@router.get("/garage", response_model=GarageOut)
def garage(db: Session = Depends(get_db)):
    return GarageOut(name=db.get(Garage, GARAGE_ID).name)


@router.patch("/garage", response_model=GarageOut)
def rename_garage(body: GarageUpdate, db: Session = Depends(get_db)):
    g = db.get(Garage, GARAGE_ID)
    g.name = body.name.strip()
    db.commit()
    return GarageOut(name=g.name)
