"""Gujarati text-to-speech through Sarvam Bulbul. Only Sarvam's HTTP service is mocked (httpx MockTransport); the real route,
validation, error mapping and caching run. Nothing here proves how the voice SOUNDS - see test_tts_live.py / docs for that."""
import base64
import json
import logging

import httpx
import pytest

from app.speech import tts as tts_mod
from app.speech.tts import SarvamTts

KEY = "unit-test-key-123"
WAV = b"RIFF" + (2000).to_bytes(4, "little") + b"WAVE" + b"fmt " + b"\x00" * 2000  # shaped like a WAV; enough for the checks
GU = "નમસ્તે, તમારી એક્ટિવાનો નંબર GJ ૦૫ AB ૧૨૩૪ છે. શું આ સાચું છે?"


class Upstream:
    def __init__(self, status=200, body=None, exc=None):
        self.status, self.exc, self.calls = status, exc, []
        self.body = body if body is not None else {"request_id": "r-1", "audios": [base64.b64encode(WAV).decode()]}

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.calls.append(request)
        if self.exc:
            raise self.exc
        return httpx.Response(self.status, json=self.body)

    def sent(self, i=-1) -> dict:
        return json.loads(self.calls[i].content)


def install(up: Upstream, **kw) -> SarvamTts:
    p = SarvamTts(api_key=kw.pop("api_key", KEY), client=httpx.Client(transport=httpx.MockTransport(up)), **kw)
    tts_mod.set_tts(p)
    return p


@pytest.fixture(autouse=True)
def _reset():
    tts_mod.set_tts(None)
    yield
    tts_mod.set_tts(None)


def post(client, text=GU, language="gu-IN", **extra):
    return client.post("/api/speech/synthesize", json={"text": text, "language": language, **extra})


# ----- success ------------------------------------------------------------------------------------------------------
def test_gujarati_text_returns_playable_wav_and_sends_the_documented_request(client):
    up = Upstream()
    install(up)
    r = post(client, pace=1.1)
    assert r.status_code == 200 and r.headers["content-type"] == "audio/wav"
    assert r.content == WAV and r.content[:4] == b"RIFF" and r.content[8:12] == b"WAVE"
    assert r.headers["cache-control"] == "no-store" and r.headers["x-tts-model"] == "bulbul:v3"
    sent = up.sent()
    assert sent["text"] == GU  # Gujarati script, Latin letters and Gujarati numerals reach the provider unchanged
    assert sent["language_code"] == "gu-IN" and sent["model"] == "bulbul:v3" and sent["speaker"] == "shubh"
    assert sent["pace"] == 1.1 and sent["output_audio_codec"] == "wav"
    assert up.calls[0].headers["api-subscription-key"] == KEY and str(up.calls[0].url) == "https://api.sarvam.ai/text-to-speech"


def test_the_key_never_appears_in_any_response(client):
    install(Upstream())
    for resp in (post(client), client.get("/api/speech/tts"), post(client, text="")):
        assert KEY not in resp.text and KEY not in str(resp.headers)


def test_model_and_speaker_come_from_configuration(client):
    up = Upstream()
    install(up, model="bulbul:v4-flash", speaker="pooja_gu_conversational")
    post(client)
    assert up.sent()["model"] == "bulbul:v4-flash" and up.sent()["speaker"] == "pooja_gu_conversational"


def test_pace_is_clamped_to_the_documented_range(client):
    up = Upstream()
    install(up)
    post(client, pace=9)
    post(client, text=GU + " ", pace=0.01)
    assert [up.sent(0)["pace"], up.sent(1)["pace"]] == [2.0, 0.5]


# ----- validation: nothing invalid ever reaches the provider -----------------------------------------------------------
@pytest.mark.parametrize("text", ["", "   ", "\n\t "])
def test_empty_text_is_refused_without_a_provider_call(client, text):
    up = Upstream()
    install(up)
    r = post(client, text=text)
    assert r.status_code == 400 and r.json()["detail"]["code"] == "tts_empty_text" and up.calls == []


def test_too_long_text_is_refused(client):
    up = Upstream()
    install(up)
    r = post(client, text="ક" * 601)
    assert r.status_code == 400 and r.json()["detail"]["code"] == "tts_text_too_long" and up.calls == []


@pytest.mark.parametrize("language", ["hi-IN", "en-IN", "ta-IN", "xx", ""])
def test_hindi_and_english_text_is_never_sent_to_the_gujarati_provider(client, language):
    up = Upstream()
    install(up)
    r = post(client, text="Hello", language=language)
    assert r.status_code == 400 and r.json()["detail"]["code"] == "tts_language" and up.calls == []


def test_control_characters_are_removed_and_whitespace_collapsed(client):
    up = Upstream()
    install(up)
    post(client, text="નમસ્તે\x00\x07  \n  દુનિયા​")
    assert up.sent()["text"] == "નમસ્તે દુનિયા​"  # control chars gone; legitimate Gujarati/format characters untouched


def test_special_characters_and_gujarati_numerals_pass_through(client):
    up = Upstream()
    install(up)
    text = "GJ ૦૫ AB ૧૨૩૪ - ₹૫૦૦ & \"ઓઇલ\" <બદલવું>?"
    assert post(client, text=text).status_code == 200
    assert up.sent()["text"] == text


# ----- credentials and provider failures ----------------------------------------------------------------------------
@pytest.mark.parametrize("key", ["", "   ", "your-sarvam-api-key"])
def test_missing_or_placeholder_key_is_a_clear_503_with_no_upstream_call(client, key):
    up = Upstream()
    install(up, api_key=key)
    r = post(client)
    assert r.status_code == 503 and r.json()["detail"]["code"] == "tts_not_configured" and up.calls == []
    assert client.get("/api/speech/tts").json()["available"] is False


def test_invalid_credentials_are_reported_without_forwarding_the_upstream_body(client):
    up = Upstream(403, {"error": {"message": "secret upstream detail incl. key echo " + KEY, "code": "invalid_api_key_error"}})
    install(up)
    r = post(client)
    assert r.status_code == 502 and r.json()["detail"]["code"] == "tts_auth"
    assert "secret upstream detail" not in r.text and KEY not in r.text


@pytest.mark.parametrize("status,code,http", [(402, "tts_quota", 502), (429, "tts_rate_limited", 429), (400, "tts_rejected", 502), (422, "tts_rejected", 502),
                                              (500, "tts_failed", 502), (503, "tts_failed", 502)])
def test_upstream_failures_map_to_stable_codes(client, status, code, http):
    install(Upstream(status, {"error": {"message": "x", "code": "y"}}))
    r = post(client)
    assert r.status_code == http and r.json()["detail"]["code"] == code


def test_timeout_and_network_failure(client):
    install(Upstream(exc=httpx.ReadTimeout("slow")))
    r = post(client)
    assert r.status_code == 504 and r.json()["detail"]["code"] == "tts_timeout"
    install(Upstream(exc=httpx.ConnectError("down")))
    r = post(client)
    assert r.status_code == 502 and r.json()["detail"]["code"] == "tts_unreachable"


@pytest.mark.parametrize("body", [{}, {"audios": []}, {"audios": ["!!!not base64!!!"]}, {"audios": [base64.b64encode(b"not a wav at all" * 100).decode()]}])
def test_a_response_that_is_not_audio_is_rejected(client, body):
    install(Upstream(200, body))
    r = post(client)
    assert r.status_code == 502 and r.json()["detail"]["code"] == "tts_bad_audio"


# ----- privacy, caching, availability --------------------------------------------------------------------------------
def test_spoken_text_is_never_logged(client, caplog):
    install(Upstream(500, {}))
    secret = "ગુપ્ત-ટેક્સ્ટ-૯૯૯"
    with caplog.at_level(logging.DEBUG):
        post(client, text=secret)
        install(Upstream(exc=httpx.ReadTimeout("t")))
        post(client, text=secret)
    assert secret not in caplog.text and KEY not in caplog.text


def test_identical_requests_are_served_from_memory_without_a_second_paid_call(client):
    up = Upstream()
    install(up)
    a, b = post(client), post(client)
    assert a.content == b.content and len(up.calls) == 1 and b.headers["x-tts-cached"] == "1"
    post(client, pace=1.2)  # a different speed is a different clip
    assert len(up.calls) == 2


def test_tts_info_reports_availability_and_languages(client):
    install(Upstream())
    i = client.get("/api/speech/tts").json()
    assert i["available"] is True and i["languages"] == ["gu-IN"] and i["model"] == "bulbul:v3" and i["max_chars"] == 600


def test_rapid_consecutive_requests_each_get_their_own_audio(client):
    from concurrent.futures import ThreadPoolExecutor

    wavs = {t: b"RIFF" + (2000).to_bytes(4, "little") + b"WAVE" + t.encode().ljust(1500, b"x") for t in ("a", "b", "c", "d")}

    def answer(request: httpx.Request) -> httpx.Response:
        text = json.loads(request.content)["text"]
        return httpx.Response(200, json={"audios": [base64.b64encode(wavs[text[-1]]).decode()]})

    tts_mod.set_tts(SarvamTts(api_key=KEY, client=httpx.Client(transport=httpx.MockTransport(answer))))
    with ThreadPoolExecutor(max_workers=4) as pool:
        got = list(pool.map(lambda t: (t, post(client, text="નમસ્તે " + t).content), "abcd"))
    assert all(c == wavs[t] for t, c in got)  # no audio is ever swapped between requests
