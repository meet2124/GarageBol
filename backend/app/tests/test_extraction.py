import pytest

from app.services import extraction as ex


def test_spec_example_is_extracted():
    d, reg = ex.build_draft("Activa hai, number GJ 05 AB 1234. Brake problem hai aur oil change karna hai.")
    assert d.vehicle_number == "GJ05AB1234" and d.vehicle_model == "Activa"
    assert [i.key for i in d.items] == ["brake_problem", "oil_change"]
    assert d.confirmed is False and d.status == "draft"


@pytest.mark.parametrize("text", [
    "gj05ab1234", "GJ 5 AB 1234", "GJ zero five a b one two three four", "जीजे 05 ए बी 1234",
])
def test_plate_variants(text):
    r = ex.find_registration(text)
    assert (r.status, r.value) == ("ok", "GJ05AB1234")


def test_gujarati_script_plate_and_devanagari_digits():
    assert ex.find_registration("જીજે ૦૫ એ બી ૧૨૩૪").value == "GJ05AB1234"
    assert ex.find_registration("GJ ०५ AB १२३४").value == "GJ05AB1234"


def test_missing_and_invalid_plates_are_never_guessed():
    assert ex.find_registration("brake kharab hai").status == "missing"
    assert ex.find_registration("XX 05 AB 1234").status == "invalid"  # XX is not an RTO code
    assert ex.find_registration("GJ 05 AB 12").status == "invalid"  # too few digits: not completed by guessing
    assert ex.find_registration("GJ 05 AB 12345").status == "invalid"


def test_unknown_model_is_none():
    assert ex.find_model("kuch bhi gaadi GJ 05 AB 1234") is None


def test_brake_pad_does_not_also_create_brake_problem():
    d, _ = ex.build_draft("peeche ka brake pad change karna hai")
    assert [(i.key, i.placement) for i in d.items] == [("brake_pad", "rear")]


def test_gujarati_and_hindi_complaints():
    d, _ = ex.build_draft("આગળનું બ્રેક ચેક કરજો")
    assert [(i.key, i.placement) for i in d.items] == [("brake_problem", "front")]
    d, _ = ex.build_draft("ऑयल बदलना है")
    assert [i.key for i in d.items] == ["oil_change"]


def test_readback_matches_spec_wording():
    d, _ = ex.build_draft("Activa GJ 05 AB 1234 brake problem and oil change")
    assert ex.readback(d).en == (
        "Your Activa number is GJ zero-five AB one-two-three-four. You reported brake problem. You requested oil change. Is everything correct?"
    )


@pytest.mark.parametrize("reply,intent", [
    ("Haan, sahi hai.", "confirm"), ("yes", "confirm"), ("हाँ सही है", "confirm"), ("હા", "confirm"),
    ("nahi", "reject"), ("galat hai", "reject"), ("", "unclear"), ("hmm", "unclear"),
    ("haan nahi", "unclear"),  # contradictory
    ("haan haan mera bhai bol raha hai ki kal aana sahi hai na dekh lo", "unclear"),  # long background chatter
])
def test_reply_classification(reply, intent):
    d, _ = ex.build_draft("Activa GJ 05 AB 1234 oil change")
    assert ex.apply_reply(reply, d).intent == intent
