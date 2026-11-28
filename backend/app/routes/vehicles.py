from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas.job import VehicleHistory
from app.services import job_service

router = APIRouter(prefix="/vehicles", tags=["vehicles"])


@router.get("/{registration_number}/history", response_model=VehicleHistory)
def history(registration_number: str, db: Session = Depends(get_db)):
    return job_service.vehicle_history(db, registration_number)
