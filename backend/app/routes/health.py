from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.database import get_db
from app.speech import service as speech_service

router = APIRouter()


@router.get("/health")
def health(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    infos = speech_service.list_provider_info()
    server = [i.id for i in infos if i.available and i.server_side]
    default = speech_service.default_provider_id()
    ready = default in server or (default == "auto" and bool(server))  # configured default is usable (e.g. Sarvam key present)
    return {"status": "ok", "database": "ok", "speech_provider": default, "speech_provider_ready": ready,
            "server_speech_providers": server, "version": "0.2.3"}
