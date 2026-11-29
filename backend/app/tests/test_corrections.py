"""Voice correction operations from the product brief + draft lifecycle safety."""
from app.tests.conftest import interpret, save

BASE = "Activa hai, GJ 05 AB 1234. Front brake problem hai aur engine oil change karna hai."


def draft_from(client, text=BASE):
    return interpret(client, text)["draft"]


def keys(draft):
    return sorted((i["key"], i["placement"]) for i in draft["items"])


def test_nahi_front_nahi_rear_brake_replaces_placement(client):
    d = draft_from(client)
    out = interpret(client, "Nahi, front nahi, rear brake", "confirming", d)
    assert out["intent"] == "update"
    assert ("brake_problem", "rear") in keys(out["draft"]) and ("brake_problem", "front") not in keys(out["draft"])
    assert ("oil_change", None) in keys(out["draft"])  # untouched
    assert BASE in out["draft"]["transcript"]  # original transcript preserved


def test_oil_change_bhi_add_karo(client):
    d = draft_from(client, "Activa GJ 05 AB 1234 brake problem")
    out = interpret(client, "Oil change bhi add karo", "confirming", d)
    assert out["intent"] == "update" and ("oil_change", None) in keys(out["draft"])


def test_air_filter_remove_kar_do(client):
    d = draft_from(client, "Activa GJ 05 AB 1234 oil change aur air filter")
    out = interpret(client, "Air filter remove kar do", "confirming", d)
    assert [k for k, _ in keys(out["draft"])] == ["oil_change"]


def test_labour_charge_add_karo(client):
    d = draft_from(client)
    out = interpret(client, "Labour charge add karo", "confirming", d)
    labour = [i for i in out["draft"]["items"] if i["kind"] == "labour"]
    assert len(labour) == 1


def test_correct_plate_by_voice_keeps_everything_else(client):
    d = draft_from(client)
    out = interpret(client, "GJ zero five AB nine nine nine nine", "confirming", d)
    assert out["draft"]["vehicle_number"] == "GJ05AB9999" and len(out["draft"]["items"]) == 2


def test_number_galat_hai_does_not_confirm_or_change(client):
    d = draft_from(client)
    out = interpret(client, "Number galat hai", "confirming", d)
    assert out["intent"] == "reject" and out["draft"]["vehicle_number"] == "GJ05AB1234"
    assert client.get("/api/jobs").json() == []  # nothing saved


def test_correction_never_creates_a_job(client):
    d = draft_from(client)
    for line in ["Nahi, front nahi, rear brake", "Oil change bhi add karo", "Labour charge add karo"]:
        d = interpret(client, line, "confirming", d)["draft"]
    assert client.get("/api/jobs").json() == []


def test_lifecycle_unconfirmed_is_rejected_then_confirmed_saves_once(client):
    d = draft_from(client)
    assert save(client, d, "req-life-0001", confirmed=False).status_code == 422
    first = save(client, d, "req-life-0001")
    again = save(client, d, "req-life-0001")  # double tap / retry after network failure
    assert first.status_code == 201 and again.status_code == 200
    assert first.json()["id"] == again.json()["id"]
    assert len(client.get("/api/jobs").json()) == 1


def test_yes_without_valid_plate_cannot_save(client):
    d = interpret(client, "Activa oil change")["draft"]  # no plate
    out = interpret(client, "Haan sahi hai", "confirming", d)
    assert out["intent"] == "unclear" and out["can_confirm"] is False


def test_draft_with_unknown_values_stays_unknown(client):
    out = interpret(client, "bike ka kuch problem hai")
    assert out["draft"]["vehicle_number"] is None and out["draft"]["vehicle_model"] is None and out["draft"]["items"] == []
    assert out["can_confirm"] is False


def test_labour_price_comes_only_from_price_list(client):
    d = draft_from(client, "Activa GJ 05 AB 1234 labour charge")
    job = save(client, d, "req-labour-0001").json()
    line = next(i for i in job["items"] if i["kind"] == "labour")
    assert line["unit_price"] == 150  # demo price-list value, not invented by the extractor
    assert d["items"][0]["unit_price"] is None
