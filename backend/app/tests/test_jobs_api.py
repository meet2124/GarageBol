from sqlalchemy.orm import Session

from app.tests.conftest import SAMPLE, interpret, save


def draft_of(client, text=SAMPLE):
    return interpret(client, text)["draft"]


def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200 and r.json()["status"] == "ok" and r.json()["database"] == "ok"


def test_preview_endpoint_and_validation(client):
    r = client.post("/api/jobs/preview", json={"transcript": SAMPLE, "language": "en-IN"})
    assert r.status_code == 200 and r.json()["can_confirm"] is True
    assert client.post("/api/jobs/preview", json={"transcript": "x" * 5000}).status_code == 422
    assert client.post("/api/jobs/preview", json={"transcript": "hi", "language": "fr-FR"}).status_code == 422


def test_preview_revalidates_hand_edited_plate(client):
    d = draft_of(client)
    d["vehicle_number"] = "gj 05 ab 9999"
    ok = client.post("/api/jobs/preview", json={"draft": d}).json()
    assert ok["draft"]["vehicle_number"] == "GJ05AB9999" and ok["can_confirm"]
    d["vehicle_number"] = "ZZ 1"
    assert client.post("/api/jobs/preview", json={"draft": d}).json()["can_confirm"] is False


def test_unconfirmed_draft_is_never_saved(client):
    r = save(client, draft_of(client), confirmed=False)
    assert r.status_code == 422 and r.json()["detail"]["code"] == "not_confirmed"
    assert client.get("/api/jobs").json() == []


def test_invalid_draft_cannot_be_saved_even_if_confirmed(client):
    d = draft_of(client)
    d["vehicle_number"] = None
    assert save(client, d).status_code == 422
    d = draft_of(client)
    d["items"] = []
    assert save(client, d).status_code == 422


def test_create_prices_from_price_list_and_never_invents(client):
    r = save(client, draft_of(client, "Activa GJ 05 AB 1234 oil change, chain, brake pad"))
    assert r.status_code == 201
    job = r.json()
    by_key = {i["catalog_key"]: i for i in job["items"]}
    assert by_key["oil_change"]["unit_price"] == 350 and by_key["brake_pad"]["unit_price"] == 250
    assert by_key["chain"]["unit_price"] is None and by_key["chain"]["kind"] == "issue"
    assert job["status"] == "confirmed" and job["job_number"].startswith("GB-")
    assert "Saved" in job["spoken_confirmation"]["en"]


def test_duplicate_confirmation_creates_one_job(client):
    d = draft_of(client)
    first = save(client, d, "same-request-id")
    second = save(client, d, "same-request-id")
    assert (first.status_code, second.status_code) == (201, 200)
    assert first.json()["id"] == second.json()["id"]
    assert len(client.get("/api/jobs").json()) == 1


def test_update_items_quantities_and_totals(client):
    job = save(client, draft_of(client)).json()
    oil = next(i for i in job["items"] if i["catalog_key"] == "oil_change")
    items = [
        {"id": oil["id"], "name": "Engine oil", "kind": "part", "quantity": 2, "unit_price": 350, "catalog_key": "oil_change"},
        {"name": "Labour", "kind": "labour", "quantity": 1, "unit_price": 150},
        {"name": "Mystery part", "kind": "part", "quantity": 1, "unit_price": None},
    ]
    p = client.patch(f"/api/jobs/{job['id']}", json={"items": items, "status": "in_progress", "notes": "customer waiting"})
    assert p.status_code == 200 and p.json()["status"] == "in_progress"
    assert len(p.json()["items"]) == 3  # the dropped brake-problem item is removed
    est = client.get(f"/api/jobs/{job['id']}/estimate").json()
    assert (est["parts_total"], est["labour_total"], est["subtotal"]) == (700, 150, 850)
    assert est["unpriced"] == ["Mystery part"]  # a missing price stays missing


def test_invoice_requires_completed_and_fully_priced(client):
    job = save(client, draft_of(client)).json()
    assert client.get(f"/api/jobs/{job['id']}/invoice.pdf").status_code == 409  # not completed
    pdf = client.get(f"/api/jobs/{job['id']}/estimate.pdf")
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
    client.patch(f"/api/jobs/{job['id']}", json={"items": [{"name": "Part X", "kind": "part", "quantity": 1, "unit_price": None}]})
    client.post(f"/api/jobs/{job['id']}/complete")
    assert client.get(f"/api/jobs/{job['id']}/invoice.pdf").status_code == 409  # unpriced
    assert client.patch(f"/api/jobs/{job['id']}", json={"notes": "x"}).status_code == 409  # completed jobs are locked


def test_complete_then_invoice_pdf(client):
    job = save(client, draft_of(client, "Activa GJ 05 AB 1234 oil change")).json()
    done = client.post(f"/api/jobs/{job['id']}/complete").json()
    assert done["status"] == "completed" and done["completed_at"]
    r = client.get(f"/api/jobs/{job['id']}/invoice.pdf")
    assert r.status_code == 200 and r.content.startswith(b"%PDF")


def test_search_and_filters(client):
    save(client, draft_of(client), "req-aaaa-0001")
    save(client, draft_of(client, "Splendor GJ 01 CD 5678 chain"), "req-aaaa-0002")
    assert len(client.get("/api/jobs?q=gj 05 ab 1234").json()) == 1
    assert len(client.get("/api/jobs?q=1234").json()) == 1
    assert client.get("/api/jobs?q=splendor").json()[0]["vehicle_number"] == "GJ01CD5678"
    assert len(client.get("/api/jobs?status=completed").json()) == 0
    assert client.get("/api/jobs?status=bogus").status_code == 422


def test_not_found_codes(client):
    assert client.get("/api/jobs/999").status_code == 404
    assert client.get("/api/vehicles/GJ01ZZ9999/history").status_code == 404
    assert client.post("/api/jobs/999/complete").status_code == 404


def test_vehicle_history_newest_first(client):
    save(client, draft_of(client, "Activa GJ 05 AB 1234 oil change"), "req-hist-0001")
    save(client, draft_of(client, "Activa GJ 05 AB 1234 chain"), "req-hist-0002")
    h = client.get("/api/vehicles/GJ 05 AB 1234/history").json()
    assert h["model"] == "Activa" and [j["items"][0]["name"] for j in h["jobs"]] == ["Chain problem", "Oil change"]
    assert "Chain problem" in h["summary"]["en"]


def test_price_list_is_demo_labelled_and_editable(client):
    prices = {p["key"]: p for p in client.get("/api/price-list").json()}
    assert prices["engine_oil"]["unit_price"] == 350 and prices["labour"]["unit_price"] == 150 and prices["engine_oil"]["is_demo"]
    r = client.put("/api/price-list", json={"key": "engine_oil", "name": "Engine oil", "kind": "part", "unit_price": 400})
    assert r.json()["unit_price"] == 400 and r.json()["is_demo"] is False
    assert client.put("/api/price-list", json={"key": "Bad Key", "name": "x", "kind": "part", "unit_price": 1}).status_code == 422


def test_stats_and_garage(client):
    save(client, draft_of(client))
    s = client.get("/api/stats").json()
    assert s["confirmed"] == 1 and s["today"] == 1
    assert client.patch("/api/garage", json={"name": "Raju Motors"}).json()["name"] == "Raju Motors"


def test_jobs_persist_across_a_new_database_connection(tmp_path):
    """Simulates a container restart: a brand-new engine on the same file still sees the confirmed job."""
    from app.database import Base, make_engine
    from app.models.job import Job
    from app.schemas.job import JobCreate
    from app.seed import seed
    from app.services import extraction
    from app.services.job_service import create_job

    url = f"sqlite:///{tmp_path / 'g.db'}"
    e1 = make_engine(url)
    Base.metadata.create_all(e1)
    with Session(e1) as db:
        seed(db, demo_jobs=False)
        draft, _ = extraction.build_draft(SAMPLE)
        create_job(db, JobCreate(client_request_id="persist-0001", confirmed=True, draft=draft))
    e1.dispose()
    e2 = make_engine(url)
    with Session(e2) as db:
        job = db.query(Job).one()
        assert job.vehicle.registration == "GJ05AB1234" and len(job.items) == 2


def test_demo_seed_is_flagged(client):
    from app.database import SessionLocal
    from app.models.job import Job
    from app.seed import _demo_jobs

    with SessionLocal() as db:
        _demo_jobs(db)
        assert db.query(Job).count() == 2 and all(j.is_demo for j in db.query(Job))
    h = client.get("/api/vehicles/GJ05AB1234/history").json()
    assert h["jobs"][0]["status"] == "completed" and h["jobs"][0]["is_demo"] is True
