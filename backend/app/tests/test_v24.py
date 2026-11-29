"""V2.4: conversational read-back, the mechanic's own vocabulary, and the correction audit trail."""
import json

import pytest

from app.database import SessionLocal
from app.models.correction import CorrectionEvent, CustomTerm
from app.schemas.job import DraftItem, DraftJob
from app.services import custom_terms, extraction, vocabulary
from app.tests.conftest import interpret
from app.tests.test_sarvam import clean_env, install, post, say  # noqa: F401  (clean_env is an autouse fixture)

PLATE = "GJ 05 AB 1234"


def draft_of(model="Activa", plate="GJ05AB1234", items=()):
    return DraftJob(vehicle_number=plate, vehicle_model=model, items=[DraftItem(**i) for i in items], transcript="x")


FRONT_BRAKE = dict(key="brake_problem", name="Brake problem", kind="issue", placement="front")
OIL = dict(key="oil_change", name="Oil change", kind="part")
CLUTCH = dict(key="clutch_plate", name="Clutch plate", kind="part")


# ===================================================================================================================
# conversational read-back
# ===================================================================================================================
def test_readback_is_a_short_conversation_in_three_languages():
    rb = extraction.readback(draft_of(items=[FRONT_BRAKE, OIL]))
    assert rb.en == ("Your Activa number is GJ zero-five AB one-two-three-four. You reported brake problem, front. "
                     "You requested oil change. Is everything correct?")
    assert rb.hi.startswith("आपकी Activa का नंबर GJ शून्य-पाँच AB एक-दो-तीन-चार है।") and "आपने बताया:" in rb.hi and "आप चाहते हैं:" in rb.hi and rb.hi.endswith("क्या यह सही है?")
    assert rb.gu.startswith("તમારી Activa નો નંબર GJ શૂન્ય-પાંચ AB એક-બે-ત્રણ-ચાર છે.") and "તમે જણાવ્યું:" in rb.gu and "તમે ઇચ્છો છો:" in rb.gu and rb.gu.endswith("શું આ બરાબર છે?")


def test_readback_without_a_known_model_says_vehicle():
    rb = extraction.readback(draft_of(model=None, items=[OIL]))
    assert rb.en.startswith("Your vehicle number is GJ zero-five AB one-two-three-four.")
    assert "आपकी गाड़ी का नंबर" in rb.hi and "તમારી ગાડીનો નંબર" in rb.gu


def test_readback_only_has_the_sentences_it_has_content_for():
    only_work = extraction.readback(draft_of(items=[OIL])).en
    assert "You reported" not in only_work and "You requested oil change." in only_work
    only_complaint = extraction.readback(draft_of(items=[FRONT_BRAKE])).en
    assert "You requested" not in only_complaint and "You reported brake problem, front." in only_complaint
    none = extraction.readback(draft_of(items=[])).en
    assert "You reported" not in none and "You requested" not in none and "I did not hear any work yet." in none


def test_readback_says_exactly_what_the_card_shows_and_nothing_else(client):
    """Every item on the card is spoken, nothing else is, and no price or invented detail ever appears."""
    out = interpret(client, f"Honda Activa {PLATE} front brake problem, clutch plate aur oil change")
    spoken = out["speak"]["en"].lower()
    for it in out["draft"]["items"]:
        assert it["name"].lower() in spoken, it["name"]
    assert "gj zero-five ab one-two-three-four" in spoken
    assert "₹" not in spoken and "rs" not in spoken.split() and "price" not in spoken and "saved" not in spoken
    assert spoken.count("you reported") == 1 and spoken.count("you requested") == 1


def test_a_plate_that_was_not_heard_is_never_read_out():
    from app.schemas.job import Issue  # noqa: F401

    rb = extraction.speak_for(draft_of(plate=None, items=[OIL]), extraction.validate(draft_of(plate=None, items=[OIL])))
    assert "GJ" not in rb.en and "vehicle number" in rb.en.lower()  # the question is "I did not catch a vehicle number", not an invented one


# ===================================================================================================================
# the mechanic's own vocabulary
# ===================================================================================================================
@pytest.mark.parametrize("category,name,brand,aliases,ok", [
    ("part", "kick rod", None, ["किक रॉड", "kick road"], True),
    ("vehicle", "Raider", "TVS", ["tvs raider"], True),
    ("service", "chain lubing", None, [], True),
    ("complaint", "engine garam", None, ["इंजन गरम"], True),
    ("garbage", "x", None, [], False),
    ("part", "", None, [], False),
    ("part", "one two three four five six", None, [], False),  # too many words
    ("part", "GJ 05 AB 1234", None, [], False),  # a plate is not vocabulary
    ("part", "call 9876543210", None, [], False),
    ("part", "ok", None, ["mail me a@b.com"], False),
    ("part", "ok", None, [f"alias{i}" for i in range(11)], False),
])
def test_custom_term_validation_keeps_to_short_workshop_words(client, category, name, brand, aliases, ok):
    r = client.post("/api/vocabulary/terms", json={"category": category, "name": name, "brand": brand, "aliases": aliases})
    assert (r.status_code == 201) is ok, r.text
    if not ok:
        d = r.json()["detail"]  # our own rules answer {code, message}; schema-level checks answer FastAPI's standard list
        assert r.status_code == 422 and (d if isinstance(d, list) else d["message"])


def test_custom_term_crud_and_duplicates(client):
    t = client.post("/api/vocabulary/terms", json={"category": "part", "name": "Kick rod", "aliases": ["kick road", "kick rod", " Kick Rod "]}).json()
    assert t["name"] == "Kick rod" and t["aliases"] == ["kick road", "kick rod"] and t["active"] is True  # variants are de-duplicated
    dup = client.post("/api/vocabulary/terms", json={"category": "part", "name": "kick  ROD"})
    assert dup.status_code == 422 and "already" in dup.json()["detail"]["message"]
    assert client.post("/api/vocabulary/terms", json={"category": "service", "name": "Kick rod"}).status_code == 201  # same word, another list
    e = client.patch(f"/api/vocabulary/terms/{t['id']}", json={"name": "Kick lever", "aliases": ["kick lever"], "active": False}).json()
    assert e["name"] == "Kick lever" and e["aliases"] == ["kick lever"] and e["active"] is False
    assert client.patch(f"/api/vocabulary/terms/{t['id']}", json={"name": "call 9876543210"}).status_code == 422
    assert len(client.get("/api/vocabulary/terms").json()) == 2
    assert client.delete(f"/api/vocabulary/terms/{t['id']}").status_code == 204
    assert client.delete(f"/api/vocabulary/terms/{t['id']}").status_code == 404
    assert client.patch("/api/vocabulary/terms/99999", json={"active": True}).status_code == 404


def test_custom_terms_are_recognised_and_shown_as_ordinary_editable_items(client):
    client.post("/api/vocabulary/terms", json={"category": "part", "name": "Kick rod", "aliases": ["किक रॉड", "kick road"]})
    client.post("/api/vocabulary/terms", json={"category": "complaint", "name": "Engine garam", "aliases": ["इंजन गरम"]})
    client.post("/api/vocabulary/terms", json={"category": "vehicle", "name": "Raider", "brand": "TVS", "aliases": ["tvs raider"]})
    out = interpret(client, f"TVS Raider {PLATE} kick road change aur इंजन गरम hai")
    d = out["draft"]
    assert d["vehicle_model"] == "Raider"
    by_name = {i["name"]: i for i in d["items"]}
    assert by_name["Kick rod"]["kind"] == "part" and by_name["Kick rod"]["key"] is None and by_name["Kick rod"]["unit_price"] is None  # never priced
    assert by_name["Engine garam"]["kind"] == "issue"
    assert d["transcript"] == f"TVS Raider {PLATE} kick road change aur इंजन गरम hai"  # the words are untouched
    assert out["can_confirm"] is True
    assert "kick rod" in out["speak"]["en"].lower()  # and it is read back like any other item


def test_a_custom_term_adds_to_an_open_job_by_reply_and_inactive_ones_are_ignored(client):
    d = interpret(client, f"Activa {PLATE} oil change")["draft"]
    t = client.post("/api/vocabulary/terms", json={"category": "part", "name": "Kick rod", "aliases": ["kick road"]}).json()
    out = interpret(client, "kick road bhi add karo", "confirming", d)
    assert out["intent"] == "update" and [i["name"] for i in out["draft"]["items"]][-1] == "Kick rod"
    client.patch(f"/api/vocabulary/terms/{t['id']}", json={"active": False})
    assert "Kick rod" not in [i["name"] for i in interpret(client, f"Activa {PLATE} kick road")["draft"]["items"]]


def test_a_known_model_is_not_overridden_by_a_custom_vehicle_and_items_are_not_duplicated(client):
    client.post("/api/vocabulary/terms", json={"category": "vehicle", "name": "Raider", "aliases": ["raider"]})
    client.post("/api/vocabulary/terms", json={"category": "part", "name": "Oil change"})
    d = interpret(client, f"Activa raider {PLATE} oil change")["draft"]
    assert d["vehicle_model"] == "Activa"  # what the catalogue recognised wins
    assert [i["name"].lower() for i in d["items"]].count("oil change") == 1


def test_custom_term_names_may_become_hints_but_aliases_and_personal_text_never(client):
    client.post("/api/vocabulary/terms", json={"category": "part", "name": "Kick rod", "aliases": ["kick road"]})
    client.post("/api/vocabulary/terms", json={"category": "part", "name": "Very long part name here ok", "aliases": []})  # >3 words: valid term, not a hint
    up = say("x")
    install(up)
    post(client)
    sent = json.loads(up.form()["keyterms"])
    assert "Kick rod" in sent and "kick road" not in sent and "Very long part name here ok" not in sent
    assert sent[0] == "Kick rod"  # the mechanic's own words come first
    assert len(sent) <= 50
    summary = client.get("/api/vocabulary").json()
    assert "Kick rod" in summary["keyterms_sent_to_sarvam"] and summary["confusions"] and summary["known_mishearings"] == len(summary["confusions"])


def test_custom_terms_persist_across_sessions(client):
    client.post("/api/vocabulary/terms", json={"category": "part", "name": "Kick rod", "aliases": ["kick road"]})
    with SessionLocal() as other:  # a brand-new session, as after an app restart
        rows = custom_terms.all_terms(other)
        assert [(r.name, r.category, r.active) for r in rows] == [("Kick rod", "part", True)]
        assert custom_terms.variants(rows[0]) == ["Kick rod", "kick road"]


# ===================================================================================================================
# correction audit trail
# ===================================================================================================================
def _actions(client):
    return [e["action"] for e in reversed(client.get("/api/corrections/events").json())]


def test_every_change_to_correction_memory_is_in_the_audit_trail(client):
    c = client.post("/api/corrections/from-edit", json={"original_text": "silensar kharab", "corrected_text": "silencer kharab", "language": "hi-IN"}).json()["remembered"][0]
    client.patch(f"/api/corrections/{c['id']}", json={"active": False})
    client.patch(f"/api/corrections/{c['id']}", json={"active": False})  # no change: not logged twice
    client.patch(f"/api/corrections/{c['id']}", json={"active": True})
    client.delete(f"/api/corrections/{c['id']}")
    assert _actions(client) == ["created", "disabled", "enabled", "deleted"]
    last = client.get("/api/corrections/events").json()[0]
    assert (last["original"], last["corrected"], last["language"]) == ("silensar", "silencer", "hi-IN")
    assert client.get("/api/corrections").json() == []  # forgotten means forgotten...


def test_a_forgotten_correction_can_be_restored_from_the_history(client):
    c = client.post("/api/corrections", json={"items": [{"original": "break pad", "corrected": "brake pad"}], "language": "en-IN", "source": "suggestion"}).json()["remembered"][0]
    client.delete(f"/api/corrections/{c['id']}")
    assert client.post("/api/speech/corrections", json={"transcript": "break pad"}).json()[0]["source"] == "builtin"  # only the built-in remains
    ev = next(e for e in client.get("/api/corrections/events").json() if e["action"] == "deleted")
    back = client.post(f"/api/corrections/events/{ev['id']}/restore")
    assert back.status_code == 201 and back.json()["corrected"] == "brake pad" and back.json()["active"] is True
    assert client.post("/api/speech/corrections", json={"transcript": "break pad"}).json()[0]["source"] == "memory"  # the rule works again
    assert _actions(client)[-1] == "restored"
    created = next(e for e in client.get("/api/corrections/events").json() if e["action"] == "created")
    assert client.post(f"/api/corrections/events/{created['id']}/restore").status_code == 422  # only a forgotten one can be restored
    assert client.post("/api/corrections/events/99999/restore").status_code == 404


def test_the_history_can_be_cleared_without_touching_the_corrections(client):
    client.post("/api/corrections", json={"items": [{"original": "break pad", "corrected": "brake pad"}], "source": "manual"})
    assert client.get("/api/corrections/events").json()
    assert client.delete("/api/corrections/events").status_code == 204
    assert client.get("/api/corrections/events").json() == []
    assert len(client.get("/api/corrections").json()) == 1


def test_a_field_edit_is_audit_only_and_never_becomes_a_rule(client):
    r = client.post("/api/corrections/field-edit", json={"field": "vehicle_model", "original": "Activa", "corrected": "Jupiter", "language": "hi-IN"})
    assert r.status_code == 201 and r.json()["logged"] is True
    ev = client.get("/api/corrections/events").json()[0]
    assert (ev["action"], ev["original"], ev["corrected"], ev["category"]) == ("field_edit", "Activa", "Jupiter", "vehicle")
    assert client.get("/api/corrections").json() == []  # not a substitution rule
    assert client.post("/api/speech/corrections", json={"transcript": "Activa brake"}).json() == []  # so "Activa" is never rewritten as "Jupiter"
    restore = client.post(f"/api/corrections/events/{ev['id']}/restore")
    assert restore.status_code == 422


def test_field_edits_with_personal_details_or_no_change_are_not_logged(client):
    for orig, new in [("GJ05AB1234", "GJ05AB9999"), ("Activa", "activa"), ("call 9876543210", "x")]:
        assert client.post("/api/corrections/field-edit", json={"field": "item", "original": orig, "corrected": new}).json()["logged"] is False
    assert client.get("/api/corrections/events").json() == []


def test_audit_trail_persists_across_sessions_and_is_ordered_newest_first(client):
    client.post("/api/corrections", json={"items": [{"original": "break pad", "corrected": "brake pad"}], "source": "manual"})
    client.post("/api/corrections/field-edit", json={"field": "vehicle_model", "original": "Activa", "corrected": "Jupiter"})
    with SessionLocal() as other:
        assert other.query(CorrectionEvent).count() == 2
    assert [e["action"] for e in client.get("/api/corrections/events").json()] == ["field_edit", "created"]
    assert len(client.get("/api/corrections/events?limit=1").json()) == 1


def test_new_tables_exist_alongside_the_old_ones_and_jobs_are_untouched(client):
    from sqlalchemy import inspect

    from app.database import engine

    names = set(inspect(engine).get_table_names())
    assert {"jobs", "vehicles", "repair_items", "price_list_items", "corrections", "correction_events", "custom_terms"} <= names
    assert CustomTerm.__tablename__ == "custom_terms" and vocabulary.SARVAM_MAX_KEYTERMS == 50
