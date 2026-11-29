"""GarageBol API entrypoint."""
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.database import SessionLocal, init_db
from app.routes import corrections, health, jobs, speech, vehicles
from app.seed import seed
from app.speech import service as speech_service


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    with SessionLocal() as db:
        seed(db)
    yield
    speech_service.shutdown()  # close the pooled speech HTTP client


app = FastAPI(title="GarageBol API", version="0.2.3", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://localhost:3000"], allow_methods=["*"], allow_headers=["*"])
for r in (health.router, jobs.router, vehicles.router, speech.router, corrections.router):
    app.include_router(r, prefix="/api")
