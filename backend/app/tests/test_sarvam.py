"""Sarvam Saaras v4 provider. ONLY the external Sarvam HTTP service is mocked (httpx.MockTransport);
the route, validation, temp-file handling, error mapping and extraction all run for real."""
import json
import os
import re
import struct

import httpx
import pytest

from app.services import vocabulary
from app.speech import service
from app.speech.providers import BrowserProvider, LocalWhisperProvider
from app.speech.sarvam import SarvamProvider
from app.tests.conftest import interpret

KEY = "test-key-NOT-A-REAL-KEY-123"
AUDIO = b"\x1aE\xdf\xa3" + b"\x00" * 2000  # WebM-looking bytes; the mocked service never decodes them


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    for name in ("SPEECH_PROVIDER", "SARVAM_API_KEY", "SARVAM_MODE", "SARVAM_MODEL", "SARVAM_LANGUAGE_CODE", "SARVAM_KEYTERMS", "SPEECH_MAX_AUDIO_SECONDS"):
        monkeypatch.delenv(name, raising=False)
    service.set_registry(None)
    yield
    service.set_registry(None)


class Upstream:
    """A fake api.sarvam.ai: records every request, answers with the configured status/body or raises."""

    def __init__(self, status=200, body=None, raises=None):
        self.status, self.raises = status, raises
        self.body = body if body is not None else {"request_id": "req-1", "transcript": "ok", "language_code": "hi-IN", "language_probability": 0.97}
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.raises:
            raise self.raises
        if isinstance(self.body, (dict, list)):
            return httpx.Response(self.status, json=self.body)
        return httpx.Response(self.status, text=self.body)

    @property
    def last(self):
        return self.requests[-1]

    def form(self) -> dict[str, str]:
        text = self.last.content.decode("utf-8", "ignore")
        return {m.group(1): m.group(2) for m in re.finditer(r'name="(\w+)"(?:; filename="[^"]*")?\r\n(?:Content-Type: [^\r\n]*\r\n)?\r\n(.*?)\r\n--', text, re.S) if m.group(1) != "file"}

    def file_part_type(self) -> str:
        m = re.search(r'name="file"; filename="[^"]*"\r\nContent-Type: ([^\r\n]+)', self.last.content.decode("utf-8", "ignore"))
        return m.group(1) if m else ""


def install(upstream: Upstream, key: str | None = KEY, **kw) -> SarvamProvider:
    p = SarvamProvider(api_key=key, client=httpx.Client(transport=httpx.MockTransport(upstream)), **kw)
    service.set_registry({"browser": BrowserProvider(), "sarvam": p})
    return p


def say(transcript, lang="hi-IN", prob=0.97):
    return Upstream(body={"request_id": "20260101_abc", "transcript": transcript, "language_code": lang, "language_probability": prob})


def post(client, data=AUDIO, ctype="audio/webm", **form):
    return client.post("/api/speech/transcribe", files={"audio": ("rec.webm", data, ctype)}, data={"language": "auto", **form})


def wav(seconds: float, rate=16000) -> bytes:
    n = int(seconds * rate * 2)
    return b"RIFF" + struct.pack("<I", 36 + n) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, rate, rate * 2, 2, 16) + b"data" + struct.pack("<I", n) + b"\x00" * n


# ---- 1-3: successful transcriptions -------------------------------------------------------------------------------
def test_hindi_transcription_returns_metadata_and_sends_documented_request(client):
    up = say("एक्टिवा, जी जे ज़ीरो फाइव ए बी वन टू थ्री फोर, ब्रेक पैड बदलना है")
    install(up)
    r = post(client, language="hi-IN")
    assert r.status_code == 200, r.text
    b = r.json()
    assert b["transcript"].startswith("एक्टिवा") and b["status"] == "ok"
    assert b["provider"] == "sarvam" and b["model"] == "saaras:v4" and b["mode"] == "codemix"
    assert b["detected_language"] == "hi-IN" and b["language_probability"] == 0.97 and b["request_id"] == "20260101_abc"
    assert b["confidence"] is None  # Sarvam sends no word-accuracy score; none is invented
    assert str(up.last.url) == "https://api.sarvam.ai/speech-to-text" and up.last.method == "POST"
    assert up.last.headers["api-subscription-key"] == KEY
    assert up.last.headers["content-type"].startswith("multipart/form-data")
    assert up.file_part_type() == "audio/webm"
    f = up.form()
    assert f["model"] == "saaras:v4" and f["mode"] == "codemix" and f["language_code"] == "hi-IN"


def test_gujarati_transcription(client):
    install(say("એક્ટિવા, બ્રેક પેડ બદલવા છે", lang="gu-IN", prob=0.91))
    b = post(client, language="gu-IN").json()
    assert b["detected_language"] == "gu-IN" and "બ્રેક" in b["transcript"] and b["language_probability"] == 0.91


def test_codemix_hinglish_transcript_and_auto_language_means_unknown(client):
    up = say("Activa ka front brake pad change karna hai, number GJ05AB1234")
    install(up)
    b = post(client, language="auto").json()  # frontend 'auto' -> Sarvam 'unknown' (automatic detection)
    assert b["transcript"] == "Activa ka front brake pad change karna hai, number GJ05AB1234"
    assert up.form()["language_code"] == "unknown" and up.form()["mode"] == "codemix"


def test_explicit_mode_override_is_validated(client):
    up = say("brake pad")
    install(up)
    assert post(client, mode="transcribe").status_code == 200 and up.form()["mode"] == "transcribe"
    n = len(up.requests)
    r = post(client, mode="translate")  # not offered by GarageBol: never reaches Sarvam
    assert r.status_code == 400 and r.json()["detail"]["code"] == "unsupported_mode" and len(up.requests) == n


# ---- 4-10: failures are explicit and distinct ---------------------------------------------------------------------
def test_empty_transcript_is_no_speech_not_a_failure(client):
    install(say("   "))
    r = post(client)
    assert r.status_code == 422 and r.json()["detail"]["code"] == "no_speech_detected"


def test_missing_api_key_is_a_clear_503_and_makes_no_upstream_call(client):
    up = say("x")
    install(up, key="")
    r = post(client)
    assert r.status_code == 503 and r.json()["detail"]["code"] == "missing_api_key"
    assert "SARVAM_API_KEY" in r.json()["detail"]["message"] and up.requests == []


def test_placeholder_key_counts_as_missing(client):
    install(say("x"), key="your-key-here-optional")
    assert post(client).json()["detail"]["code"] == "missing_api_key"


@pytest.mark.parametrize("status,body,code,http", [
    (403, {"error": {"message": "SECRET-UPSTREAM-DETAIL", "code": "invalid_api_key_error", "request_id": "r"}}, "invalid_api_key", 502),
    (429, {"error": {"message": "SECRET-UPSTREAM-DETAIL"}}, "rate_limited", 429),
    (503, "SECRET-UPSTREAM-DETAIL", "upstream_unavailable", 503),
    (500, "SECRET-UPSTREAM-DETAIL", "upstream_error", 502),
])
def test_upstream_errors_map_to_specific_codes_without_leaking_the_body(client, status, body, code, http):
    install(Upstream(status=status, body=body))
    r = post(client)
    assert r.status_code == http and r.json()["detail"]["code"] == code
    assert "SECRET-UPSTREAM-DETAIL" not in r.text and KEY not in r.text


def test_timeout_and_network_failure_are_distinct(client):
    install(Upstream(raises=httpx.ReadTimeout("slow")))
    r = post(client)
    assert r.status_code == 504 and r.json()["detail"]["code"] == "timeout"
    install(Upstream(raises=httpx.ConnectError("https://api.sarvam.ai refused")))
    r = post(client)
    assert r.status_code == 502 and r.json()["detail"]["code"] == "network_error" and "refused" not in r.text


@pytest.mark.parametrize("body", ["<html>gateway</html>", {"request_id": "r"}, {"transcript": None}, [1, 2]])
def test_malformed_upstream_response_is_reported_not_invented(client, body):
    install(Upstream(body=body))
    r = post(client)
    assert r.status_code == 502 and r.json()["detail"]["code"] == "bad_response"


def test_bad_settings_rejected_by_sarvam_are_a_configuration_error(client):
    install(Upstream(status=400, body={"error": {"message": "Invalid mode"}}))
    assert post(client).json()["detail"]["code"] == "bad_request"


# ---- 11-13: audio validation happens before anything is uploaded ---------------------------------------------------
def test_empty_recording_never_reaches_sarvam(client):
    up = say("x")
    install(up)
    r = post(client, data=b"")
    assert r.status_code == 400 and r.json()["detail"]["code"] == "empty_recording" and up.requests == []


def test_unsupported_mime_type_never_reaches_sarvam(client):
    up = say("x")
    install(up)
    r = post(client, ctype="text/plain")
    assert r.status_code == 415 and r.json()["detail"]["code"] == "unsupported_audio" and up.requests == []


def test_audio_longer_than_30s_is_refused_with_a_clear_message(client):
    up = say("x")
    install(up)
    r = post(client, duration_ms="31000")  # reported by the recorder (WebM cannot be measured without a decoder)
    assert r.status_code == 413 and r.json()["detail"]["code"] == "audio_too_long" and "30 seconds" in r.json()["detail"]["message"]
    r = post(client, data=wav(31), ctype="audio/wav")  # a WAV is measured from its header
    assert r.status_code == 413 and r.json()["detail"]["code"] == "audio_too_long"
    assert up.requests == []
    assert post(client, data=wav(5), ctype="audio/wav", duration_ms="29000").status_code == 200  # within the limit


def test_sarvam_own_duration_error_is_mapped_too(client):
    install(Upstream(status=400, body={"error": {"message": "Audio duration exceeds the maximum limit of 30 seconds", "code": "invalid_request_error"}}))
    r = post(client)
    assert r.status_code == 413 and r.json()["detail"]["code"] == "audio_too_long"


def test_unreadable_audio_reported_by_sarvam(client):
    install(Upstream(status=400, body={"error": {"message": "Failed to read the file, please check the audio format"}}))
    assert post(client).json()["detail"]["code"] == "audio_unreadable"


# ---- 14: keyterms --------------------------------------------------------------------------------------------------
def test_keyterms_respect_sarvam_limits_and_include_workshop_words(client):
    up = say("x")
    install(up)
    post(client)
    terms = json.loads(up.form()["keyterms"])
    assert 0 < len(terms) <= 50 and all(0 < len(t) <= 64 for t in terms)
    assert {"Activa", "brake", "spark plug", "engine oil", "mechanic"} <= set(terms)
    assert len({t.lower() for t in terms}) == len(terms)


def test_keyterms_can_be_disabled_and_extended(client, monkeypatch):
    up = say("x")
    install(up)
    post(client, use_vocabulary="false")
    assert "keyterms" not in up.form()
    monkeypatch.setenv("SARVAM_KEYTERMS", "Bullet 350, " + "x" * 80 + ", Hunter")
    terms = vocabulary.sarvam_keyterms()
    assert terms[:2] == ["Bullet 350", "Hunter"] and not any(len(t) > 64 for t in terms) and len(terms) <= 50


def test_keyterms_are_hints_only_nothing_is_added_to_the_job(client):
    install(say("bas brake"))
    transcript = post(client).json()["transcript"]
    draft = interpret(client, transcript)["draft"]
    assert draft["vehicle_model"] is None  # the hint list contains many models; none was invented into the job


# ---- 15: provider selection ----------------------------------------------------------------------------------------
def test_sarvam_is_the_default_provider(client):
    assert service.default_provider_id() == "sarvam"
    body = client.get("/api/speech/providers").json()
    assert body["default_provider"] == "sarvam"
    sarvam = next(p for p in body["providers"] if p["id"] == "sarvam")
    assert sarvam["available"] is False and "SARVAM_API_KEY" in sarvam["reason"] and sarvam["tested_languages"] == []
    assert body["server_transcription_available"] is False  # no key -> honestly unavailable, app still serves
    health = client.get("/api/health").json()
    assert health["speech_provider"] == "sarvam" and health["speech_provider_ready"] is False


def test_with_a_key_sarvam_is_available_and_ready(client):
    install(say("x"))
    assert client.get("/api/speech/providers").json()["server_transcription_available"] is True
    assert client.get("/api/health").json()["speech_provider_ready"] is True


def test_no_silent_fallback_to_whisper_when_sarvam_has_no_key(client):
    whisper = LocalWhisperProvider("small", model_factory=lambda _n: None)
    service.set_registry({"browser": BrowserProvider(), "sarvam": SarvamProvider(api_key=""), "local-whisper": whisper})
    r = post(client)
    assert r.status_code == 503 and r.json()["detail"]["code"] == "missing_api_key"


def test_explicit_other_provider_and_auto_scan_order(client, monkeypatch):
    up = say("x")
    sarvam = SarvamProvider(api_key=KEY, client=httpx.Client(transport=httpx.MockTransport(up)))
    whisper = LocalWhisperProvider("small", model_factory=lambda _n: None)
    service.set_registry({"browser": BrowserProvider(), "sarvam": sarvam, "local-whisper": whisper})
    assert service.pick_server_provider(None).id == "sarvam"
    assert service.pick_server_provider("local-whisper").id == "local-whisper"
    monkeypatch.setenv("SPEECH_PROVIDER", "auto")
    assert service.pick_server_provider(None).id == "sarvam"  # sarvam first when scanning
    monkeypatch.setenv("SPEECH_PROVIDER", "local-whisper")
    assert service.pick_server_provider(None).id == "local-whisper"


def test_misconfigured_mode_is_reported_not_crashed(client):
    install(say("x"), mode="verbatim")
    r = post(client)
    assert r.status_code == 503 and r.json()["detail"]["code"] == "provider_misconfigured" and "SARVAM_MODE" in r.json()["detail"]["message"]


# ---- 16: temporary files ------------------------------------------------------------------------------------------
@pytest.mark.parametrize("upstream", [say("brake pad"), Upstream(status=503, body="down"), Upstream(raises=httpx.ReadTimeout("t"))])
def test_temp_audio_is_deleted_on_success_and_on_every_failure(client, upstream):
    seen: list[str] = []

    class Spy(SarvamProvider):
        def transcribe(self, audio_path, language, prompt, mode=None, memory=None, custom=None):
            assert os.path.exists(audio_path)
            seen.append(audio_path)
            return super().transcribe(audio_path, language, prompt, mode, memory, custom)

    service.set_registry({"sarvam": Spy(api_key=KEY, client=httpx.Client(transport=httpx.MockTransport(upstream)))})
    post(client)
    assert len(seen) == 1 and not os.path.exists(seen[0])


# ---- 17: the transcript flows through the existing extraction unchanged -----------------------------------------------
def test_transcript_reaches_existing_extraction_and_never_auto_saves(client):
    spoken = "Activa hai, G J zero five A B one two three four, front brake pad change aur oil change"
    install(say(spoken, lang="hi-IN"))
    t = post(client, language="auto").json()
    assert t["transcript"] == spoken  # byte-for-byte what Sarvam returned
    res = interpret(client, t["transcript"], lang="hi-IN")
    assert res["intent"] == "draft" and res["draft"]["vehicle_number"] == "GJ05AB1234" and res["can_confirm"] is True
    assert res["draft"]["confirmed"] is False
    assert [i["key"] for i in res["draft"]["items"]] == ["brake_pad", "oil_change"]
    assert client.get("/api/jobs").json() == []  # nothing saved by transcription or extraction
    saved = client.post("/api/jobs", json={"client_request_id": "req-sarvam-0001", "confirmed": False, "draft": res["draft"]})
    assert saved.status_code == 422 and saved.json()["detail"]["code"] == "not_confirmed"


def test_a_transcript_that_extraction_cannot_use_is_still_returned_intact(client):
    install(say("namaste kaise ho"))
    t = post(client).json()
    assert t["transcript"] == "namaste kaise ho" and t["status"] == "ok"  # transcription succeeded on its own
    res = interpret(client, t["transcript"])
    assert res["can_confirm"] is False  # extraction found nothing usable - and nothing was saved or lost


def test_api_key_never_appears_in_any_response(client):
    install(say("x"))
    for r in (post(client), client.get("/api/speech/providers"), client.get("/api/health")):
        assert KEY not in r.text and "api-subscription-key" not in r.text.lower()
