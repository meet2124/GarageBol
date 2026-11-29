"""V2.3: structured workshop vocabulary, correction memory, vehicle-number intelligence, real-revenue-only stats.
Only the external Sarvam HTTP service is ever mocked; everything else runs for real against the in-memory test database."""
import json
from types import SimpleNamespace

import pytest

from app.services import correction_memory, extraction, vocabulary
from app.services import workshop_vocabulary as wv
from app.services.catalog import BRAND_OF, VEHICLE_MODELS
from app.services.registration import parse_registration
from app.tests.conftest import interpret, save
from app.tests.test_sarvam import clean_env, install, post, say  # noqa: F401  (clean_env is an autouse fixture)

PLATE = "GJ 05 AB 1234"


def mem(original, corrected, category="part", active=True, id=1):
    return SimpleNamespace(id=id, original=original, corrected=corrected, category=category, active=active, language=None)


# ===================================================================================================================
# structured vocabulary
# ===================================================================================================================
def test_packaged_vocabulary_is_valid_and_structured():
    v = wv.VOCAB
    assert v.source == "packaged" and v.warnings == ()
    brands = {x.brand for x in v.vehicles}
    assert {"Honda", "Hero", "TVS", "Bajaj", "Royal Enfield"} <= brands
    assert BRAND_OF["Activa"] == "Honda" and BRAND_OF["Classic"] == "Royal Enfield" and BRAND_OF["Jupiter"] == "TVS"
    assert all(v.vehicles) and v.terms and v.confusions and v.keyterm_priority


def test_a_custom_vocabulary_file_extends_the_app_and_bad_entries_are_skipped_not_fatal(tmp_path):
    f = tmp_path / "mine.json"
    f.write_text(json.dumps({
        "vehicles": [{"brand": "TVS", "model": "Raider", "aliases": ["TVS Raider", "raider"]}, {"brand": "", "model": "x", "aliases": []}],
        "terms": [{"en": "fork oil", "category": "part"}, {"hi": "no english name"}],
        "confusions": [{"heard": "fork oyl", "meant": "fork oil"}, {"heard": "same", "meant": "same"}],
        "keyterm_priority": ["Raider"],
    }), encoding="utf-8")
    v = wv.load(f)
    assert [x.model for x in v.vehicles] == ["Raider"] and v.vehicles[0].aliases == ("tvs raider", "raider")
    assert [t.en for t in v.terms] == ["fork oil"] and [c.heard for c in v.confusions] == ["fork oyl"]
    assert len(v.warnings) == 3 and v.source == str(f)


def test_a_broken_vocabulary_file_falls_back_to_the_packaged_one(tmp_path):
    bad = tmp_path / "bad.json"
    bad.write_text("{ not json", encoding="utf-8")
    assert wv.load(bad).source == "packaged"
    assert wv.load(tmp_path / "missing.json").source == "packaged"


@pytest.mark.parametrize("text,model", [
    ("Honda Activa brake adjustment", "Activa"), ("Hero Splendor chain sprocket", "Splendor"), ("TVS Jupiter puncture repair", "Jupiter"),
    ("TVS Apache servicing", "Apache"), ("Bajaj Pulsar spark plug", "Pulsar"), ("Royal Enfield Classic oil change", "Classic"),
    ("एक्टिवा की सर्विस", "Activa"), ("એક્ટિવા નું બ્રેક", "Activa"), ("hero hf deluxe air filter", "HF Deluxe"),
])
def test_brand_qualified_models_resolve_to_the_model(text, model):
    assert extraction.find_model(text) == model


@pytest.mark.parametrize("text,keys", [
    ("clutch plate", ["clutch_plate"]), ("brake shoe", ["brake_shoe"]), ("brake pad", ["brake_pad"]), ("spark plug", ["spark_plug"]),
    ("air filter", ["air_filter"]), ("chain sprocket", ["chain_sprocket"]), ("battery", ["battery"]),
    ("engine oil change", ["oil_change"]), ("brake adjustment", ["brake_adjustment"]), ("servicing", ["general_service"]),
    ("puncture repair", ["puncture_repair"]), ("washing", ["washing"]), ("bike wash", ["washing"]),
    ("ब्रेक एडजस्टमेंट", ["brake_adjustment"]), ("बाइक वॉशिंग", ["washing"]), ("पंचर रिपेयर", ["puncture_repair"]),
    ("બ્રેક એડજસ્ટમેન્ટ", ["brake_adjustment"]), ("પંચર રિપેર", ["puncture_repair"]), ("brake adjust kar do", ["brake_adjustment"]),
])
def test_parts_and_services_are_extracted_in_english_hindi_gujarati_and_hinglish(text, keys):
    assert [m.key for m in extraction.find_items(text)] == keys


def test_a_bare_puncture_is_still_a_tyre_complaint_while_puncture_repair_is_work():
    assert [m.key for m in extraction.find_items("puncture hai")] == ["tyre"]
    item = extraction.make_item("puncture_repair", None)
    assert item.kind == "labour"  # work to do, not a complaint - the job card shows it under Requested work


def test_vocabulary_endpoint_shows_what_is_known_and_what_would_be_sent(client):
    d = client.get("/api/vocabulary").json()
    assert d["keyterm_limits"] == {"max_terms": 50, "max_chars": 64}
    assert len(d["keyterms_sent_to_sarvam"]) <= 50 and all(len(t) <= 64 for t in d["keyterms_sent_to_sarvam"])
    assert {"brand": "Honda", "model": "Activa"} in d["vehicles"]
    assert any(p["en"] == "Clutch plate" for p in d["parts"]) and any(s["en"] == "Washing" for s in d["services"])
    assert d["source"] == "packaged" and d["warnings"] == []


# ===================================================================================================================
# hints: limits, ordering and privacy
# ===================================================================================================================
def test_sarvam_keyterms_respect_the_documented_limits_and_lead_with_the_most_useful_terms():
    terms = vocabulary.sarvam_keyterms()
    assert vocabulary.SARVAM_MAX_KEYTERMS == 50 and vocabulary.SARVAM_MAX_TERM_CHARS == 64
    assert len(terms) <= 50 and all(len(t) <= 64 for t in terms) and len({t.lower() for t in terms}) == len(terms)
    assert terms[:5] == ["Activa", "Jupiter", "Splendor", "Shine", "Access"]


def test_whisper_prompt_hint_keeps_models_inside_its_length_cap():
    h = vocabulary.prompt_hint()
    assert len(h) <= 400 and "Activa" in h and "brake" in h.lower()


def test_only_plain_categorised_workshop_terms_can_become_hints():
    rows = [
        mem("spark plag", "spark plug", "part"), mem("raidar", "Raider", "vehicle"),
        mem("ramesh bhai", "Suresh bhai", "other"),  # a name: category other -> never a hint
        mem("gj zero five", "GJ 05 AB 1234", "part"),  # a plate smuggled into a 'part': digits -> never a hint
        mem("a b c d e", "one two three four five", "term"),  # too many words
        mem("old", "washing", "service", active=False),  # switched off by the mechanic
    ]
    assert vocabulary.memory_hint_terms(rows) == ["spark plug", "Raider"]
    assert vocabulary.sarvam_keyterms(memory=rows)[:2] == ["spark plug", "Raider"]  # the mechanic's own terms lead


def test_memory_hints_can_be_switched_off(monkeypatch):
    monkeypatch.setenv("SARVAM_USE_CORRECTION_HINTS", "false")
    assert "Raider" not in vocabulary.sarvam_keyterms(memory=[mem("raidar", "Raider", "vehicle")])


def test_hints_sent_to_sarvam_contain_hintable_memory_but_never_names_or_other_text(client):
    up = say("x")
    install(up)
    client.post("/api/corrections", json={"items": [{"original": "silensar", "corrected": "Raider"}], "source": "manual"})
    row = client.get("/api/corrections").json()[0]
    assert row["category"] == "other"  # 'Raider' is not (yet) in the vocabulary: categorised from vocabulary, not from free text
    client.post("/api/corrections", json={"items": [{"original": "splendar", "corrected": "Splendor"}, {"original": "ramesh bhai", "corrected": "Suresh bhai"}], "source": "manual"})
    post(client)
    sent = json.loads(up.form()["keyterms"])
    assert "Splendor" in sent and "Suresh bhai" not in sent and "Raider" not in sent and "ramesh bhai" not in sent


# ===================================================================================================================
# correction memory
# ===================================================================================================================
@pytest.mark.parametrize("a,b,ok", [
    ("break pad", "brake pad", True), ("क्लच लेट", "क्लच प्लेट", True), ("સ્પાર્ક પલગ", "સ્પાર્ક પ્લગ", True),
    ("GJ 05 AB 1234", "GJ 05 AB 1235", False),  # vehicle numbers are never remembered
    ("jee jay zero five", "GJ05", False), ("call 9876543210", "call 9876543211", False), ("mail a@b.com", "mail c@d.com", False),
    ("brake pad", "Brake Pad", False),  # no real change
    ("one two three four five", "a", False),  # too long
    ("", "x", False),
])
def test_acceptable_pairs_keep_to_short_workshop_phrases_and_exclude_personal_details(a, b, ok):
    assert correction_memory.acceptable(a, b)[0] is ok


def test_editing_a_transcript_yields_phrase_replacements_not_whole_sentences():
    assert correction_memory.diff_phrases("break pad change karna hai", "brake pad change karna hai") == [("break", "brake")]
    assert correction_memory.diff_phrases("clutch late aur spare plug", "clutch plate aur spark plug") == [("late", "plate"), ("spare", "spark")]
    assert correction_memory.diff_phrases("activa brake", "completely different sentence about something else entirely") == []  # a rewrite
    assert correction_memory.diff_phrases("only deletion here", "only here") == []  # nothing replaced


def test_correction_memory_lifecycle_store_use_switch_off_and_forget(client):
    r = client.post("/api/corrections/from-edit", json={"original_text": "Activa silensar kharab hai", "corrected_text": "Activa silencer kharab hai", "language": "hi-IN"})
    assert r.status_code == 201
    body = r.json()
    assert [(x["original"], x["corrected"], x["language"], x["source"]) for x in body["remembered"]] == [("silensar", "silencer", "hi-IN", "edit")]
    rid = body["remembered"][0]["id"]

    assert client.post("/api/corrections/from-edit", json={"original_text": "silensar", "corrected_text": "silencer"}).json()["remembered"][0]["use_count"] == 2  # same fix again

    s = client.post("/api/speech/corrections", json={"transcript": "Splendor silensar kharab"}).json()
    assert [(c["heard"], c["suggestion"], c["source"], c["memory_id"]) for c in s] == [("silensar", "silencer", "memory", rid)]

    assert client.patch(f"/api/corrections/{rid}", json={"active": False}).json()["active"] is False  # reversible, not destructive
    assert client.post("/api/speech/corrections", json={"transcript": "silensar kharab"}).json() == []
    assert client.patch(f"/api/corrections/{rid}", json={"active": True}).json()["active"] is True
    assert len(client.post("/api/speech/corrections", json={"transcript": "silensar kharab"}).json()) == 1

    assert client.delete(f"/api/corrections/{rid}").status_code == 204
    assert client.post("/api/speech/corrections", json={"transcript": "silensar kharab"}).json() == []  # forgotten completely
    assert client.get("/api/corrections").json() == []
    assert client.delete(f"/api/corrections/{rid}").status_code == 404


def test_remembering_accepted_suggestions_and_refusing_personal_details(client):
    r = client.post("/api/corrections", json={"items": [
        {"original": "break pad", "corrected": "brake pad"},
        {"original": "GJ 05 AB 1234", "corrected": "GJ 05 AB 1235"},
        {"original": "call 98765 43210", "corrected": "call 98765 43211"},
    ], "language": "en-IN", "source": "suggestion"}).json()
    assert [x["corrected"] for x in r["remembered"]] == ["brake pad"] and r["remembered"][0]["category"] == "part"
    assert {s["original"] for s in r["skipped"]} == {"GJ 05 AB 1234", "call 98765 43210"} and all("not remembered" in s["reason"] for s in r["skipped"])
    assert len(client.get("/api/corrections").json()) == 1  # the plate and the phone number were NOT kept


def test_a_wholesale_rewrite_remembers_nothing(client):
    r = client.post("/api/corrections/from-edit", json={"original_text": "Activa brake problem hai", "corrected_text": "completely different sentence about oil change"}).json()
    assert r["remembered"] == [] and client.get("/api/corrections").json() == []


def test_saved_corrections_are_used_by_extraction_visibly_and_never_rewrite_the_transcript(client):
    spoken = f"Activa {PLATE} spark plag change"
    control = interpret(client, spoken)
    assert [i["key"] for i in control["draft"]["items"]] == []  # without the memory nothing is understood
    client.post("/api/corrections", json={"items": [{"original": "spark plag", "corrected": "spark plug"}], "source": "manual"})

    out = interpret(client, spoken)
    assert [i["key"] for i in out["draft"]["items"]] == ["spark_plug"]
    assert out["draft"]["transcript"] == spoken  # the mechanic's words are untouched
    notes = [i for i in out["issues"] if i["code"] == "memory_correction"]
    assert len(notes) == 1 and notes[0]["severity"] == "warning"  # announced, not silent, and not blocking
    assert "spark plag" in notes[0]["message"]["en"] and "spark plug" in notes[0]["message"]["en"] and notes[0]["message"]["hi"] and notes[0]["message"]["gu"]
    assert out["can_confirm"] is True

    prev = client.post("/api/jobs/preview", json={"transcript": spoken, "language": "en-IN"}).json()  # the preview endpoint uses it too
    assert [i["key"] for i in prev["draft"]["items"]] == ["spark_plug"]

    client.delete(f"/api/corrections/{client.get('/api/corrections').json()[0]['id']}")  # forget -> the effect disappears with it
    assert interpret(client, spoken)["draft"]["items"] == []


def test_memory_also_applies_to_replies_but_keeps_the_transcript_trail_in_the_users_words(client):
    client.post("/api/corrections", json={"items": [{"original": "spark plag", "corrected": "spark plug"}], "source": "manual"})
    d = interpret(client, f"Activa {PLATE} oil change")["draft"]
    out = interpret(client, "spark plag bhi", "confirming", d)
    assert out["intent"] == "update" and "spark_plug" in [i["key"] for i in out["draft"]["items"]]
    assert out["draft"]["transcript"].endswith("| spark plag bhi")  # not "spark plug bhi"
    assert any(i["code"] == "memory_correction" for i in out["issues"])


def test_vocabulary_suggestions_are_still_proposals_and_flag_their_source(client):
    s = client.post("/api/speech/corrections", json={"transcript": "break pad change"}).json()
    assert s[0]["source"] == "builtin" and s[0]["suggestion"] == "brake pad" and s[0]["category"] == "part"


# ===================================================================================================================
# vehicle-number intelligence
# ===================================================================================================================
@pytest.mark.parametrize("spoken,confidence", [
    ("GJ 05 AB 1234", "high"), ("GJ05AB1234", "high"), ("gj-05-ab-1234", "high"), ("number GJ 23 AB 1023 hai", "high"),
    ("GJ zero five AB one two three four", "check"), ("G J zero five A B one two three four", "check"),
    ("जी जे ज़ीरो फाइव ए बी वन टू थ्री फोर", "check"), ("જી જે બે ત્રણ એ બી એક શૂન્ય બે ત્રણ", "check"),
    ("GJ 23 AB one zero two three", "check"), ("GJ 5 AB 1234", "check"),  # a single-digit district had to be padded: say so
])
def test_registration_confidence_says_whether_the_number_was_written_or_rebuilt(spoken, confidence):
    r = extraction.find_registration(spoken)
    assert r.status == "ok" and r.confidence == confidence


def test_two_different_valid_plates_are_ambiguous_and_never_resolved_by_picking_one():
    r = extraction.find_registration("pehle GJ 05 AB 1234 tha, ab GJ 23 AB 1023 hai")
    assert r.status == "ambiguous" and r.candidates == ("GJ05AB1234", "GJ23AB1023") and r.raw == "GJ 05 AB 1234 / GJ 23 AB 1023"
    assert extraction.find_registration("GJ 05 AB 1234 ... yes GJ 05 AB 1234").status == "ok"  # the same plate twice is not ambiguous


def test_an_ambiguous_number_blocks_confirmation_and_asks(client):
    out = interpret(client, "Activa GJ 05 AB 1234 aur GJ 23 AB 1023 brake pad")
    assert out["draft"]["vehicle_number"] is None  # neither guessed
    assert out["can_confirm"] is False
    blocking = [i for i in out["issues"] if i["code"] == "ambiguous_registration"]
    assert blocking and blocking[0]["severity"] == "blocking" and "GJ 05 AB 1234" in blocking[0]["message"]["en"] and blocking[0]["message"]["gu"]
    assert out["speak"]["en"] == blocking[0]["message"]["en"]  # the read-back IS the question
    assert save(client, out["draft"]).status_code == 422


def test_a_number_built_from_spoken_words_is_a_warning_that_asks_for_a_check(client):
    spoken = interpret(client, "Activa G J zero five A B one two three four brake pad")
    assert spoken["draft"]["vehicle_number"] == "GJ05AB1234" and spoken["can_confirm"] is True  # still usable once checked
    check = [i for i in spoken["issues"] if i["code"] == "check_registration"]
    assert check and check[0]["severity"] == "warning" and "GJ 05 AB 1234" in check[0]["message"]["en"] and check[0]["message"]["hi"] and check[0]["message"]["gu"]
    written = interpret(client, f"Activa {PLATE} brake pad")
    assert not [i for i in written["issues"] if i["code"] == "check_registration"]


def test_a_typed_or_hand_edited_number_needs_no_check(client):
    d = interpret(client, "Activa G J zero five A B one two three four brake pad")["draft"]
    edited = client.post("/api/jobs/preview", json={"draft": {**d, "vehicle_number": "GJ05AB1234"}, "language": "en-IN"}).json()
    assert not [i for i in edited["issues"] if i["code"] == "check_registration"]


def test_a_spoken_plate_correction_asks_for_a_check_and_an_ambiguous_reply_changes_nothing(client):
    d = interpret(client, f"Activa {PLATE} brake pad")["draft"]
    fixed = interpret(client, "GJ zero five AB nine nine nine nine", "confirming", d)
    assert fixed["intent"] == "update" and fixed["draft"]["vehicle_number"] == "GJ05AB9999"
    assert any(i["code"] == "check_registration" for i in fixed["issues"])
    amb = interpret(client, "GJ 05 AB 1111 ya GJ 23 AB 2222", "confirming", d)
    assert amb["draft"]["vehicle_number"] == "GJ05AB1234" and amb["intent"] != "update"  # kept, not swapped to either
    assert amb["speak"]["en"].startswith("I heard more than one vehicle number")


def test_registration_endpoint_reports_confidence_and_ambiguity(client):
    ok = client.post("/api/registration/parse", json={"text": "GJ zero five AB one two three four"}).json()
    assert ok["status"] == "valid" and ok["confidence"] == "check" and ok["formatted"] == PLATE
    assert client.post("/api/registration/parse", json={"text": PLATE}).json()["confidence"] == "high"
    amb = client.post("/api/registration/parse", json={"text": "GJ 05 AB 1234 or GJ 23 AB 1023"}).json()
    assert amb["status"] == "ambiguous" and amb["normalized"] is None and "GJ 23 AB 1023" in amb["problems"][0]
    assert parse_registration("GJ 23 AB ten twenty three").status == "missing"  # still never guessed


# ===================================================================================================================
# dashboard revenue: real data only
# ===================================================================================================================
def _complete_priced_job(client, plate="GJ05AB1234", text="brake pad change"):
    d = interpret(client, f"Activa {plate} {text}")["draft"]
    job = save(client, d, request_id=f"rev-{plate}-{text[:4]}-001").json()
    return client.post(f"/api/jobs/{job['id']}/complete").json()


def test_revenue_is_absent_while_prices_are_the_demonstration_list(client):
    _complete_priced_job(client)
    s = client.get("/api/stats").json()
    assert s["revenue"] is None and s["revenue_jobs"] == 0 and "demonstration" in s["revenue_note"].lower()


def test_revenue_counts_only_completed_priced_jobs_at_the_garages_own_prices(client):
    for key, name, kind, price in [("engine_oil", "Engine oil", "part", 400), ("brake_pad", "Brake pad", "part", 300), ("spark_plug", "Spark plug", "part", 150),
                                   ("air_filter", "Air filter", "part", 100), ("labour", "Labour", "labour", 200)]:
        assert client.put("/api/price-list", json={"key": key, "name": name, "kind": kind, "unit_price": price}).status_code == 200
    assert client.get("/api/stats").json()["revenue"] is None  # nothing completed yet: no figure, and no invented zero
    _complete_priced_job(client, "GJ05AB1234", "brake pad change")  # 300
    _complete_priced_job(client, "GJ01CD5678", "spark plug change")  # 150
    d = interpret(client, f"Activa GJ23AB1023 {'brake pad'}")["draft"]
    save(client, d, request_id="rev-open-job-0001")  # confirmed but NOT completed -> not revenue
    unpriced = interpret(client, "Activa GJ09EF1111 clutch plate")["draft"]  # no price known for a clutch plate
    uj = save(client, unpriced, request_id="rev-unpriced-0001").json()
    client.post(f"/api/jobs/{uj['id']}/complete")  # completed but unpriced -> not revenue
    s = client.get("/api/stats").json()
    assert s["revenue"] == 450 and s["revenue_jobs"] == 2 and s["revenue_note"] is None
