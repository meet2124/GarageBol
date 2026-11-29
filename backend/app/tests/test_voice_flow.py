from app.tests.conftest import SAMPLE, interpret, save


def keys(draft):
    return [(i["key"], i["placement"]) for i in draft["items"]]


def test_full_flow_new_draft_then_confirm(client):
    r = interpret(client, SAMPLE)
    assert r["intent"] == "draft" and r["can_confirm"] is True
    assert "Is everything correct?" in r["speak"]["en"] and "Activa" in r["speak"]["en"]
    c = interpret(client, "Haan, sahi hai.", stage="confirming", draft=r["draft"])
    assert c["intent"] == "confirm" and c["draft"]["confirmed"] is False  # server never flips confirmed itself


def test_missing_vehicle_number_blocks_confirmation(client):
    r = interpret(client, "brake problem hai aur oil change")
    assert r["can_confirm"] is False and r["issues"][0]["code"] == "missing_registration"
    c = interpret(client, "haan sahi hai", stage="confirming", draft=r["draft"])
    assert c["intent"] == "unclear"  # "yes" cannot confirm an incomplete draft


def test_invalid_plate_reported_not_corrected(client):
    r = interpret(client, "Activa XX 05 AB 1234 oil change")
    assert r["draft"]["vehicle_number"] is None
    assert r["issues"][0]["code"] == "invalid_registration"


def test_rejection_keeps_draft(client):
    r = interpret(client, SAMPLE)
    n = interpret(client, "nahi", stage="confirming", draft=r["draft"])
    assert n["intent"] == "reject" and n["draft"] == r["draft"]


def test_correction_changes_only_the_relevant_entry(client):
    r = interpret(client, "Activa GJ 05 AB 1234 aage ka brake pad aur oil change")
    assert keys(r["draft"]) == [("brake_pad", "front"), ("oil_change", None)]
    u = interpret(client, "Aage nahi, peeche ka brake pad", stage="confirming", draft=r["draft"])
    assert u["intent"] == "update"
    assert keys(u["draft"]) == [("brake_pad", "rear"), ("oil_change", None)]
    assert u["draft"]["vehicle_number"] == "GJ05AB1234"
    assert "rear" in u["speak"]["en"] and "Is everything correct?" in u["speak"]["en"]


def test_correction_replaces_generic_brake_problem(client):
    r = interpret(client, SAMPLE)
    u = interpret(client, "aage nahi, peeche ka brake pad", stage="confirming", draft=r["draft"])
    assert keys(u["draft"]) == [("brake_pad", "rear"), ("oil_change", None)]


def test_add_and_remove_items(client):
    r = interpret(client, "Activa GJ 05 AB 1234 oil change")
    a = interpret(client, "chain bhi add kar do", stage="confirming", draft=r["draft"])
    assert [i["key"] for i in a["draft"]["items"]] == ["oil_change", "chain"]
    d = interpret(client, "chain hata do", stage="confirming", draft=a["draft"])
    assert [i["key"] for i in d["draft"]["items"]] == ["oil_change"]


def test_silence_is_not_approval(client):
    r = interpret(client, SAMPLE)
    assert interpret(client, "   ", stage="confirming", draft=r["draft"])["intent"] == "unclear"


def test_history_question_uses_last_job(client):
    r = interpret(client, SAMPLE)
    save(client, r["draft"])
    h = interpret(client, "Is gaadi mein pichhli baar kya repair hua tha? GJ 05 AB 1234")
    assert h["intent"] == "history" and "Brake problem" in h["speak"]["en"]
    none = interpret(client, "pichhli baar kya hua tha GJ 01 ZZ 9999")
    assert "no earlier repair record" in none["speak"]["en"]
