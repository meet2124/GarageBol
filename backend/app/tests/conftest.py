import os

os.environ["DATABASE_URL"] = "sqlite://"  # in-memory, set before the app imports its engine
os.environ["SEED_DEMO_DATA"] = "false"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.database import Base, SessionLocal, engine, init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.seed import seed  # noqa: E402


@pytest.fixture()
def client():
    Base.metadata.drop_all(engine)
    init_db()
    with SessionLocal() as db:
        seed(db, demo_jobs=False)
    return TestClient(app)


SAMPLE = "Activa hai, number GJ 05 AB 1234. Brake problem hai aur oil change karna hai."


def interpret(client, transcript, stage="idle", draft=None, lang="hi-IN"):
    r = client.post("/api/voice/interpret", json={"transcript": transcript, "stage": stage, "draft": draft, "language": lang})
    assert r.status_code == 200, r.text
    return r.json()


def save(client, draft, request_id="req-0001-abcd", confirmed=True):
    return client.post("/api/jobs", json={"client_request_id": request_id, "confirmed": confirmed, "draft": draft})
