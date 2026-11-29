"""Optional live check against the real Sarvam API. Skipped unless SARVAM_API_KEY is set, so the normal suite needs no key.

This proves only that the key, endpoint, multipart request and response parsing work end to end. It sends a second of
synthetic silence, so it says NOTHING about recognition accuracy - that needs real recordings (docs/SARVAM_EVAL.md).
Run:  SARVAM_API_KEY=... python -m pytest app/tests/test_sarvam_live.py -q
"""
import os
import struct

import pytest

from app.speech import service
from app.speech.base import TranscriptionFailed
from app.speech.sarvam import SarvamProvider

pytestmark = pytest.mark.skipif(not os.getenv("SARVAM_API_KEY"), reason="SARVAM_API_KEY is not set (optional live test)")


def _silence_wav(seconds: int = 1, rate: int = 16000) -> bytes:
    n = seconds * rate * 2
    return b"RIFF" + struct.pack("<I", 36 + n) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, rate, rate * 2, 2, 16) + b"data" + struct.pack("<I", n) + b"\x00" * n


@pytest.mark.parametrize("mode", ["codemix", "transcribe"])
def test_live_round_trip_authenticates_and_parses(tmp_path, mode):
    path = tmp_path / "silence.wav"
    path.write_bytes(_silence_wav())
    try:
        result = SarvamProvider().transcribe(str(path), "auto", "hints", mode=mode)
    except TranscriptionFailed as e:
        assert e.code not in {"invalid_api_key", "bad_request", "bad_response"}, f"{e.code}: {e}"  # auth/config/shape must be right
        return  # rate limit / overload are environmental, not a code defect
    assert result.model == "saaras:v4" and result.mode == mode and isinstance(result.text, str)  # silence may legitimately be ""


def test_live_through_the_service_layer(monkeypatch):
    monkeypatch.setenv("SPEECH_PROVIDER", "sarvam")
    service.set_registry(None)
    try:
        out = service.transcribe_upload(_silence_wav(), "audio/wav", "auto", None)
        assert out.provider == "sarvam"
    except service.SpeechError as e:
        assert e.code in {"no_speech_detected", "rate_limited", "upstream_unavailable", "timeout"}, f"{e.code}: {e.message}"
    finally:
        service.set_registry(None)
