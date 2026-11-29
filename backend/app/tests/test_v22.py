"""V2.2 regressions: language really reaches Sarvam, replies are tied to their own recording, the audio sent is the audio
recorded, and a different vehicle number is never swapped in silently. Only the external Sarvam HTTP service is mocked."""
import hashlib
from concurrent.futures import ThreadPoolExecutor

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.registration import parse_registration
from app.speech import service
from app.speech.providers import BrowserProvider
from app.speech.sarvam import SarvamProvider
from app.tests.conftest import interpret, save
from app.tests.test_sarvam import AUDIO, KEY, Upstream, clean_env, install, post, say, wav  # noqa: F401  (clean_env is an autouse fixture)


# ===== language: the UI choice reaches Sarvam, Auto is always 'unknown', and what Sarvam reports is what we report =====
@pytest.mark.parametrize("selected,sent", [("auto", "unknown"), ("hi-IN", "hi-IN"), ("gu-IN", "gu-IN"), ("en-IN", "en-IN")])
def test_selected_language_is_the_language_code_sent_to_sarvam(client, selected, sent):
    up = say("x")
    install(up)
    b = post(client, language=selected).json()
    assert up.form()["language_code"] == sent
    assert b["language_sent"] == sent and b["language_requested"] == selected


def test_environment_can_never_override_the_ui_language(client, monkeypatch):
    monkeypatch.setenv("SARVAM_LANGUAGE_CODE", "hi-IN")  # a stale variable from an older setup must be inert
    up = say("x")
    install(up)
    post(client, language="auto")
    assert up.form()["language_code"] == "unknown"  # Auto stays auto-detect
    post(client, language="gu-IN")
    assert up.form()["language_code"] == "gu-IN"  # a manual choice is not replaced by any default


def test_reported_language_is_what_sarvam_returned_not_what_was_selected(client):
    install(say("એક્ટિવા બ્રેક પેડ", lang="gu-IN", prob=0.88))
    b = post(client, language="hi-IN").json()  # mechanic forced Hindi, engine says Gujarati
    assert b["language_requested"] == "hi-IN" and b["detected_language"] == "gu-IN" and b["language_sent"] == "hi-IN"
    assert b["language_probability"] == 0.88 and b["confidence"] is None  # language-ID probability is not an accuracy score


def test_no_language_reported_stays_none_rather_than_echoing_the_selection(client):
    install(Upstream(body={"request_id": "r", "transcript": "brake pad", "language_code": None, "language_probability": None}))
    b = post(client, language="hi-IN").json()
    assert b["detected_language"] is None and b["language_probability"] is None


# ===== every reply is tied to ITS recording =====
def test_utterance_id_is_echoed_back_unchanged(client):
    install(say("x"))
    assert post(client, utterance_id="u7-abc123").json()["utterance_id"] == "u7-abc123"
    assert post(client).json()["utterance_id"] is None


def test_concurrent_recordings_never_swap_transcripts(tmp_path):
    """Two recordings in flight at once: each reply must carry its own transcript and its own id.
    The suite's in-memory database is one shared connection (StaticPool) that is not safe across threads, so this test uses
    its own file database - one connection per thread, as in production."""
    from sqlalchemy.orm import sessionmaker

    from app.database import Base, get_db, make_engine

    eng = make_engine(f"sqlite:///{(tmp_path / 'concurrent.db').as_posix()}")
    Base.metadata.create_all(eng)
    Session = sessionmaker(bind=eng, autoflush=False, expire_on_commit=False)

    def own_db():
        db = Session()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = own_db
    def answer(request: httpx.Request) -> httpx.Response:
        body = request.content
        if b"HINDI-AUDIO" in body:
            return httpx.Response(200, json={"request_id": "r-hi", "transcript": "ब्रेक पैड बदलना है", "language_code": "hi-IN", "language_probability": 0.9})
        return httpx.Response(200, json={"request_id": "r-gu", "transcript": "બ્રેક પેડ બદલવા છે", "language_code": "gu-IN", "language_probability": 0.9})

    service.set_registry({"sarvam": SarvamProvider(api_key=KEY, client=httpx.Client(transport=httpx.MockTransport(answer)))})
    hindi = b"\x1aE\xdf\xa3" + b"HINDI-AUDIO" + b"\x00" * 1500
    gujarati = b"\x1aE\xdf\xa3" + b"GUJARATI-AUDIO" + b"\x00" * 1500

    def one(args):
        audio, uid = args
        c = TestClient(app)
        r = c.post("/api/speech/transcribe", files={"audio": ("r.webm", audio, "audio/webm")}, data={"language": "auto", "utterance_id": uid})
        return uid, r.json()

    jobs = [(hindi, f"hi-{i}") for i in range(6)] + [(gujarati, f"gu-{i}") for i in range(6)]
    try:
        with ThreadPoolExecutor(max_workers=8) as pool:
            out = dict(pool.map(one, jobs))
    finally:
        app.dependency_overrides.pop(get_db, None)
        eng.dispose()
    for uid, body in out.items():
        assert body["utterance_id"] == uid
        want = "hi-IN" if uid.startswith("hi-") else "gu-IN"
        assert body["detected_language"] == want and body["request_id"] == ("r-hi" if want == "hi-IN" else "r-gu")


# ===== audio integrity: the audio Sarvam receives is the audio the browser recorded =====
def test_audio_sent_to_sarvam_is_byte_identical_to_the_upload(client):
    up = say("x")
    install(up)
    sha = hashlib.sha256(AUDIO).hexdigest()
    b = post(client, client_sha256=sha, duration_ms="4200").json()
    a = b["audio"]
    assert a["received_bytes"] == len(AUDIO) and a["received_sha256"] == sha
    assert a["sent_bytes"] == len(AUDIO) and a["sent_sha256"] == sha and a["sent_matches_received"] is True
    assert a["client_matches_received"] is True and a["duration_ms_reported"] == 4200
    assert AUDIO in up.last.content  # the exact bytes are inside the multipart body that went to Sarvam
    assert hashlib.sha256(AUDIO).hexdigest() == a["sent_sha256"]


def test_audio_that_changed_in_transit_is_refused_before_anything_is_sent(client):
    up = say("x")
    install(up)
    r = post(client, client_sha256="0" * 64)
    assert r.status_code == 422 and r.json()["detail"]["code"] == "upload_corrupted" and up.requests == []


@pytest.mark.parametrize("ctype,filename_ext,upstream_type", [
    ("audio/webm;codecs=opus", ".webm", "audio/webm"),  # what Chrome/Edge MediaRecorder produces
    ("audio/webm", ".webm", "audio/webm"),
    ("audio/ogg;codecs=opus", ".ogg", "audio/ogg"),  # Firefox
    ("audio/mp4", ".m4a", "audio/mp4"),  # Safari
    ("audio/wav", ".wav", "audio/wav"),
])
def test_container_filename_and_content_type_match_the_recording(client, ctype, filename_ext, upstream_type):
    up = say("x")
    install(up)
    a = post(client, ctype=ctype).json()["audio"]
    assert a["content_type_received"] == ctype.split(";")[0] and a["sent_content_type"] == upstream_type
    assert a["sent_filename"].endswith(filename_ext) and a["container"] == filename_ext.lstrip(".")
    assert up.file_part_type() == upstream_type


def test_sample_rate_is_reported_only_when_it_can_really_be_read(client):
    install(say("x"))
    webm = post(client).json()["audio"]
    assert webm["wav"] is None  # WebM/Opus needs a decoder: unknown is reported as unknown, never guessed
    w = post(client, data=wav(2, rate=16000), ctype="audio/wav").json()["audio"]["wav"]
    assert w == {"sample_rate": 16000, "channels": 1, "bits_per_sample": 16, "seconds": 2.0}


def test_no_unnecessary_conversion_the_upload_is_forwarded_untouched(client):
    up = say("x")
    install(up)
    wav_bytes = wav(1)
    post(client, data=wav_bytes, ctype="audio/wav")
    assert wav_bytes in up.last.content  # not re-encoded, resampled or trimmed


# ===== a different vehicle number is never swapped in or merged silently =====
def _draft(client, text="Activa hai, number GJ 05 AB 1234. Brake pad change aur oil change."):
    return interpret(client, text)["draft"]


def test_new_plate_with_new_work_is_a_conflict_and_changes_nothing(client):
    d = _draft(client)
    out = interpret(client, "Activa, number GJ 23 AB 1023, air filter change", "confirming", d)
    assert out["intent"] == "conflict"
    assert out["draft"]["vehicle_number"] == "GJ05AB1234"  # NOT swapped
    assert [i["key"] for i in out["draft"]["items"]] == [i["key"] for i in d["items"]]  # NOT merged
    assert out["vehicle_number"] == "GJ23AB1023"  # the number that was heard, offered for the mechanic to judge
    assert "GJ" in out["speak"]["en"] and "GJ zero-five" in out["speak"]["en"] and "GJ two-three" in out["speak"]["en"]
    assert client.get("/api/jobs").json() == []  # and nothing was saved


def test_conflict_speaks_in_all_three_languages(client):
    d = _draft(client)
    s = interpret(client, "number GJ 23 AB 1023 air filter", "confirming", d)["speak"]
    assert s["en"] and s["hi"] and s["gu"] and "GJ" in s["hi"] and "GJ" in s["gu"]


def test_a_plate_on_its_own_is_still_a_correction(client):
    d = _draft(client)
    out = interpret(client, "GJ zero five AB nine nine nine nine", "confirming", d)
    assert out["intent"] == "update" and out["draft"]["vehicle_number"] == "GJ05AB9999" and len(out["draft"]["items"]) == 2


def test_restating_the_same_model_with_a_corrected_plate_is_still_a_correction(client):
    d = _draft(client)
    out = interpret(client, "Activa, GJ zero five AB nine nine nine nine", "confirming", d)
    assert out["intent"] == "update" and out["draft"]["vehicle_number"] == "GJ05AB9999"


def test_same_plate_with_extra_work_is_a_normal_update(client):
    d = _draft(client)
    out = interpret(client, "GJ 05 AB 1234 air filter bhi", "confirming", d)
    assert out["intent"] == "update" and "air_filter" in [i["key"] for i in out["draft"]["items"]]


def test_a_new_job_after_discard_is_a_plain_draft_not_a_conflict(client):
    out = interpret(client, "Activa number GJ 23 AB 1023 air filter")  # stage idle: there is no open draft to conflict with
    assert out["intent"] == "draft" and out["draft"]["vehicle_number"] == "GJ23AB1023"


# ===== vehicle registration numbers =====
@pytest.mark.parametrize("spoken,expected", [
    ("GJ 05 AB 1234", "GJ05AB1234"),
    ("GJ 23 AB 1023", "GJ23AB1023"),
    ("GJ23AB1023", "GJ23AB1023"),
    ("G J two three A B one zero two three", "GJ23AB1023"),
    ("जी जे 23 ए बी 1023", "GJ23AB1023"),
    ("जी जे दो तीन ए बी एक शून्य दो तीन", "GJ23AB1023"),
    ("जी जे टू थ्री ए बी वन ज़ीरो टू थ्री", "GJ23AB1023"),
    ("જી જે બે ત્રણ એ બી એક શૂન્ય બે ત્રણ", "GJ23AB1023"),
    ("જી જે ટુ થ્રી એ બી વન ઝીરો ટુ થ્રી", "GJ23AB1023"),
    ("GJ 23 AB one zero double three", "GJ23AB1033"),  # "double three" really is 3,3
])
def test_spoken_registration_numbers_are_normalised(spoken, expected):
    r = parse_registration(spoken)
    assert r.status == "valid" and r.normalized == expected


@pytest.mark.parametrize("spoken,status", [
    ("GJ 23 AB ten twenty three", "missing"),  # ambiguous grouping: not guessed
    ("जी जे तेईस ए बी एक हज़ार तेईस", "missing"),  # spoken as quantities: not guessed
    ("GJ 23 AB 1O23", "partial"),  # letter O is never turned into a zero
    ("GJ 23 AB 102", "partial"),  # a missing digit is never invented
    ("GJ 23 AB 10233", "invalid"),  # an extra digit is never dropped
    ("XX 23 AB 1023", "invalid"),  # not a real state/UT code
])
def test_uncertain_registrations_are_never_autocorrected(spoken, status):
    r = parse_registration(spoken)
    assert r.status == status and r.normalized is None and r.problems  # reported for the mechanic to fix


def test_an_uncertain_number_cannot_be_saved(client):
    d = interpret(client, "Activa GJ 23 AB 1O23 oil change")["draft"]
    assert d["vehicle_number"] is None  # not filled in
    assert save(client, d).status_code == 422
    assert client.get("/api/jobs").json() == []
