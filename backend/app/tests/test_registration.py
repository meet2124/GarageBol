import pytest

from app.services.extraction import build_draft, find_registration
from app.services.registration import parse_registration


@pytest.mark.parametrize("spoken", [
    "GJ zero five AB one two three four",
    "G J zero five A B one two three four",
    "जी जे ज़ीरो फाइव ए बी वन टू थ्री फोर",
    "જી જે ઝીરો ફાઇવ એ બી વન ટુ થ્રી ફોર",
    "GJ शून्य पाँच AB एक दो तीन चार",  # Hindi digit words
    "GJ શૂન્ય પાંચ AB એક બે ત્રણ ચાર",  # Gujarati digit words
    "gj zero five ab ek do teen char",  # Hinglish digit words
    "jee jay zero five ay bee one two three four",  # spelled Latin letter names
    "gj05ab1234",
    "GJ-05  A B - 1234",  # odd spacing / punctuation from ASR
    "जीजे ०५ एबी १२३४",  # Devanagari numerals + merged letter names
])
def test_spoken_plate_normalises_to_gj05ab1234(spoken):
    assert find_registration(spoken).value == "GJ05AB1234"


def test_double_digit_word():
    assert find_registration("GJ zero five AB double one two three").value == "GJ05AB1123"


@pytest.mark.parametrize("spoken", ["GJ zero five AB one two three", "XX 05 AB 1234", "GJ 05 AB 12345", "बस ब्रेक ठीक करो"])
def test_never_invents_or_repairs(spoken):
    assert find_registration(spoken).value is None


def test_parse_valid_keeps_original_and_parts():
    r = parse_registration("G J zero five A B one two three four")
    assert (r.status, r.normalized, r.formatted) == ("valid", "GJ05AB1234", "GJ 05 AB 1234")
    assert r.original == "G J zero five A B one two three four"
    assert r.parts == {"state": "GJ", "district": "05", "series": "AB", "number": "1234"}


def test_parse_partial_exposes_interpretation_without_completing_it():
    r = parse_registration("GJ zero five AB one two three")
    assert r.status == "partial" and r.normalized is None
    assert r.interpreted == "GJ 05 AB 123"  # nothing appended to "complete" the plate
    assert any("4 digits" in p for p in r.problems)


def test_parse_invalid_state_code():
    r = parse_registration("XX 05 AB 1234")
    assert r.status == "invalid" and r.normalized is None


def test_parse_missing():
    assert parse_registration("brake problem").status == "missing"


def test_full_example_from_brief():
    d, _ = build_draft("Activa hai, GJ 05 AB 1234. Front brake problem hai aur engine oil change karna hai.")
    assert d.vehicle_number == "GJ05AB1234" and d.vehicle_model == "Activa"
    assert [(i.key, i.placement) for i in d.items] == [("brake_problem", "front"), ("oil_change", None)]
    assert d.status == "draft" and d.confirmed is False


def test_registration_endpoint(client):
    r = client.post("/api/registration/parse", json={"text": "જી જે ઝીરો ફાઇવ એ બી વન ટુ થ્રી ફોર"})
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "valid" and body["formatted"] == "GJ 05 AB 1234"
    assert body["original"].startswith("જી જે")
