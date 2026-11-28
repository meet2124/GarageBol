"""First-start seeding: the sample garage + demonstration price list (+ optional demo jobs)."""
import datetime as dt
import os

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.job import Garage, Job, PriceListItem
from app.schemas.job import DraftItem, DraftJob, JobCreate
from app.services.extraction import make_item
from app.services.job_service import GARAGE_ID, create_job
from app.services.pricing import DEMO_PRICES


def seed(db: Session, demo_jobs: bool | None = None) -> None:
    if not db.get(Garage, GARAGE_ID):
        db.add(Garage(id=GARAGE_ID, name="Sample Garage (demo)"))
        db.flush()
    if not db.scalar(select(PriceListItem).limit(1)):
        db.add_all(PriceListItem(garage_id=GARAGE_ID, key=k, name=n, kind=kind, unit_price=p, is_demo=True) for k, n, kind, p in DEMO_PRICES)
    db.commit()

    if demo_jobs is None:
        demo_jobs = os.getenv("SEED_DEMO_DATA", "true").lower() == "true"
    if demo_jobs and not db.scalar(select(Job).limit(1)):
        _demo_jobs(db)


def _demo_jobs(db: Session) -> None:
    """Clearly flagged is_demo=True rows so the history feature can be shown on first run."""
    old = create_job(db, JobCreate(client_request_id="demo-seed-0001", confirmed=True, draft=DraftJob(
        vehicle_number="GJ05AB1234", vehicle_model="Activa", transcript="(demo data)",
        items=[make_item("oil_change", None), make_item("brake_pad", "front"), DraftItem(name="Labour", kind="labour", unit_price=150)],
    )), is_demo=True)[0]
    old.status, old.completed_at = "completed", dt.datetime.now(dt.timezone.utc).replace(tzinfo=None) - dt.timedelta(days=34)
    old.created_at = old.completed_at - dt.timedelta(hours=3)
    create_job(db, JobCreate(client_request_id="demo-seed-0002", confirmed=True, draft=DraftJob(
        vehicle_number="GJ01CD5678", vehicle_model="Splendor", transcript="(demo data)",
        items=[make_item("chain", None), make_item("air_filter", None)],
    )), is_demo=True)
    db.commit()
