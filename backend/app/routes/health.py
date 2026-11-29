from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.database import get_db
from app.speech import service as speech_service

router = APIRouter()


@router.get("/health")
def health(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    server = [i.id for i in speech_service.list_provider_info() if i.available and i.server_side]
    return {"status": "ok", "database": "ok", "speech_provider": "browser", "server_speech_providers": server, "version": "0.2.0"}
