import io
import json
import urllib.error
from types import SimpleNamespace

import pytest

from app.services.vocabulary import prompt_hint, suggest_corrections
from app.speech import service
from app.speech.base import TranscriptionResult
from app.speech.providers import BrowserProvider, CloudProvider, LocalWhisperProvider

AUDIO = b"\x1aE\xdf\xa3" + b"\x00" * 2000  # webm-looking bytes; fake providers never decode them


class FakeProvider:
    id = "local-whisper"

    def __init__(self, text="Activa GJ 05 AB 1234 front brake", available=True):
        self.text, self.available, self.calls, self.seen_files = text, available, [], []

    def info(self):
        return SimpleNamespace(id=self.id, available=self.available, reason="fake", server_side=True)

    def transcribe(self, path, language, prompt):
        import os
        self.seen_files.append(path)
        assert os.path.exists(path)
        self.calls.append((language, prompt))
        return TranscriptionResult(text=self.text, detected_language="hi")


@pytest.fixture(autouse=True)
def reset_registry(monkeypatch):
    monkeypatch.setenv("SPEECH_PROVIDER", "auto")  # these tests cover the generic provider scan; Sarvam's default path is in test_sarvam.py
    monkeypatch.delenv("SARVAM_API_KEY", raising=False)
    service.set_registry(None)
    yield
    service.set_registry(None)


def use(*providers):
    service.set_registry({p.id: p for p in providers})


def post(client, data=AUDIO, ctype="audio/webm", **form):
    return client.post("/api/speech/transcribe", files={"audio": ("rec.webm", data, ctype)}, data={"language": "hi-IN", **form})


def test_providers_endpoint_works_without_any_keys(client):
    r = client.get("/api/speech/providers")
    assert r.status_code == 200
    body = r.json()
    ids = {p["id"]: p for p in body["providers"]}
    assert ids["browser"]["available"] and not ids["browser"]["server_side"]
    assert not ids["cloud"]["available"] and not ids["local-whisper"]["available"]
    assert body["server_transcription_available"] is False
    assert all(p["tested_languages"] == [] for p in body["providers"])  # nothing is claimed as tested
    assert set(body["languages"]) == {"gu-IN", "hi-IN", "en-IN", "mr-IN", "bn-IN", "ta-IN", "te-IN", "kn-IN", "ml-IN", "pa-IN"}


def test_transcribe_without_provider_is_a_clear_503(client):
    r = post(client)
    assert r.status_code == 503 and r.json()["detail"]["code"] == "no_server_provider"


def test_transcribe_happy_path_returns_structured_result_and_cleans_temp(client):
    fake = FakeProvider("break pad change")
    use(BrowserProvider(), fake)
    r = post(client)
    assert r.status_code == 200
    b = r.json()
    assert b["transcript"] == "break pad change"  # original preserved exactly
    assert b["provider"] == "local-whisper" and b["confidence"] is None  # never fabricated
    assert b["proposed_corrections"][0]["suggestion"] == "brake pad"
    assert isinstance(b["duration_ms"], int)
    import os
    assert fake.seen_files and not os.path.exists(fake.seen_files[0])
    assert fake.calls[0][0] == "hi-IN" and "brake" in (fake.calls[0][1] or "").lower()


def test_vocabulary_hint_can_be_disabled(client):
    fake = FakeProvider()
    use(fake)
    post(client, use_vocabulary="false")
    assert fake.calls[0][1] is None


def test_empty_recording(client):
    use(FakeProvider())
    r = post(client, data=b"")
    assert r.status_code == 400 and r.json()["detail"]["code"] == "empty_recording"


def test_too_short_recording(client):
    use(FakeProvider())
    assert post(client, data=b"abc").json()["detail"]["code"] == "recording_too_short"


def test_unsupported_audio_type(client):
    use(FakeProvider())
    r = post(client, ctype="text/plain")
    assert r.status_code == 415 and r.json()["detail"]["code"] == "unsupported_audio"


def test_oversize_upload(client, monkeypatch):
    use(FakeProvider())
    monkeypatch.setattr(service, "MAX_BYTES", 1000)
    r = post(client, data=b"x" * 1500)
    assert r.status_code == 413


def test_unsupported_language(client):
    use(FakeProvider())
    r = post(client, language="xx-XX")
    assert r.status_code == 400 and r.json()["detail"]["code"] == "unsupported_language"


def test_auto_language_is_accepted(client):
    fake = FakeProvider()
    use(fake)
    assert post(client, language="auto").status_code == 200
    assert fake.calls[0][0] == "auto"


def test_unavailable_requested_provider(client):
    use(FakeProvider(available=False))
    r = post(client, provider="local-whisper")
    assert r.status_code == 503 and r.json()["detail"]["code"] == "provider_unavailable"


def test_unknown_provider(client):
    use(FakeProvider())
    assert post(client, provider="nope").json()["detail"]["code"] == "unknown_provider"


def test_browser_provider_cannot_take_uploads(client):
    use(BrowserProvider())
    assert post(client, provider="browser").json()["detail"]["code"] == "browser_provider"


def test_silent_audio_returns_no_speech(client):
    use(FakeProvider(text="   "))
    r = post(client)
    assert r.status_code == 422 and r.json()["detail"]["code"] == "no_speech_detected"


def test_provider_failure_is_502_and_temp_file_removed(client):
    from app.speech.base import TranscriptionFailed

    class Boom(FakeProvider):
        def transcribe(self, path, language, prompt):
            self.seen_files.append(path)
            raise TranscriptionFailed("engine crashed")

    boom = Boom()
    use(boom)
    r = post(client)
    assert r.status_code == 502
    import os
    assert not os.path.exists(boom.seen_files[0])


# ---- providers themselves (no network, no model download)

def test_local_whisper_unconfigured_and_configured():
    assert not LocalWhisperProvider(model_name="").info().available
    fake_model = SimpleNamespace(transcribe=lambda path, **kw: ([SimpleNamespace(text=" ગુજરાતી ")], SimpleNamespace(language="gu", language_probability=0.9)))
    p = LocalWhisperProvider(model_name="tiny", model_factory=lambda name: fake_model)
    assert p.info().available
    r = p.transcribe("x.wav", "hi-IN", None)
    assert r.text == "ગુજરાતી" and r.confidence is None
    assert any("heard 'gu'" in w for w in r.warnings)  # mismatch between requested and detected is surfaced


def test_local_whisper_engine_error_is_wrapped():
    from app.speech.base import TranscriptionFailed

    def boom(path, **kw):
        raise RuntimeError("secret internals")

    p = LocalWhisperProvider(model_name="tiny", model_factory=lambda n: SimpleNamespace(transcribe=boom))
    with pytest.raises(TranscriptionFailed) as e:
        p.transcribe("x.wav", "en-IN", None)
    assert "secret internals" not in str(e.value)


def test_cloud_provider_parses_response_and_never_invents_confidence(tmp_path):
    f = tmp_path / "a.webm"
    f.write_bytes(AUDIO)
    seen = {}

    def opener(req, timeout):
        seen["auth"], seen["timeout"], seen["body"] = req.headers["Authorization"], timeout, req.data
        return io.BytesIO(json.dumps({"text": "Activa ka chain loose hai", "language": "hindi"}).encode())

    p = CloudProvider(api_key="sk-test", base_url="https://example.invalid/v1", timeout=5, opener=opener)
    r = p.transcribe(str(f), "hi-IN", "hint")
    assert r.text == "Activa ka chain loose hai" and r.confidence is None
    assert seen["auth"] == "Bearer sk-test" and seen["timeout"] == 5
    assert b'name="language"' in seen["body"] and b"hint" in seen["body"]


def test_cloud_provider_unavailable_without_key_or_with_placeholder():
    assert not CloudProvider(api_key="").info().available
    assert not CloudProvider(api_key="your-key-here-optional").info().available


@pytest.mark.parametrize("exc,needle", [
    (urllib.error.HTTPError("u", 401, "no", {}, None), "HTTP 401"),
    (urllib.error.URLError("down"), "Could not reach"),
    (TimeoutError(), "timed out"),
])
def test_cloud_provider_failures(tmp_path, exc, needle):
    from app.speech.base import TranscriptionFailed

    f = tmp_path / "a.webm"
    f.write_bytes(AUDIO)

    def opener(req, timeout):
        raise exc

    with pytest.raises(TranscriptionFailed) as e:
        CloudProvider(api_key="sk-test", opener=opener).transcribe(str(f), "en-IN", None)
    assert needle in str(e.value)


# ---- vocabulary

def test_vocabulary_proposes_but_never_rewrites():
    text = "Break pad change aur ear filter"
    out = suggest_corrections(text)
    assert [(c.heard, c.suggestion) for c in out] == [("Break pad", "brake pad"), ("ear filter", "air filter")]
    assert text == "Break pad change aur ear filter"


def test_vocabulary_no_proposal_when_already_right():
    assert suggest_corrections("brake pad change") == []


def test_prompt_hint_is_bounded_and_mentions_domain_terms():
    h = prompt_hint()
    assert len(h) <= 400 and "Activa" in h


def test_corrections_endpoint(client):
    r = client.post("/api/speech/corrections", json={"transcript": "break pad"})
    assert r.json()[0]["suggestion"] == "brake pad"


# ---- other languages & draft lifecycle still safe

def test_other_indian_language_codes_accepted_by_voice_api(client):
    r = client.post("/api/voice/interpret", json={"transcript": "Activa GJ 05 AB 1234 brake problem", "language": "mr-IN", "stage": "idle"})
    assert r.status_code == 200 and r.json()["can_confirm"] is True
