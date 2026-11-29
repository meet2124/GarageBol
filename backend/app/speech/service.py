"""Upload validation + provider selection for POST /api/speech/transcribe. Audio lives only in a temp file that is always removed."""
import hashlib
import os
import re
import struct
import tempfile
import time
from dataclasses import dataclass, field
from pathlib import Path

from app.services.vocabulary import prompt_hint, suggest_corrections
from app.speech.base import (
    AUTO, SUPPORTED_LANGUAGES, ProviderInfo, ProviderUnavailable, SpeechProvider, TranscriptionFailed,
)
from app.speech.providers import BrowserProvider, CloudProvider, LocalWhisperProvider
from app.speech.sarvam import MODES as SARVAM_MODES, SarvamProvider, close_shared_client

MAX_BYTES = int(os.getenv("SPEECH_MAX_UPLOAD_BYTES", str(10 * 1024 * 1024)))
MAX_AUDIO_SECONDS = min(float(os.getenv("SPEECH_MAX_AUDIO_SECONDS", "30")), 30.0)  # Sarvam's synchronous limit is 30 s
DEFAULT_PROVIDER = "sarvam"
MIN_BYTES = 800  # a real recording is larger than a few hundred bytes of container header
ALLOWED_TYPES = {
    "audio/webm": ".webm", "audio/ogg": ".ogg", "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/wave": ".wav",
    "audio/mp4": ".m4a", "audio/x-m4a": ".m4a", "audio/mpeg": ".mp3", "audio/aac": ".aac", "video/webm": ".webm",
}


class SpeechError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


@dataclass
class Outcome:
    transcript: str
    provider: str
    detected_language: str | None
    confidence: float | None
    duration_ms: int
    warnings: list[str] = field(default_factory=list)
    corrections: list = field(default_factory=list)
    model: str | None = None
    mode: str | None = None
    request_id: str | None = None
    language_probability: float | None = None
    language_sent: str | None = None
    utterance_id: str | None = None
    audio: dict = field(default_factory=dict)  # integrity facts about the audio that was received and sent


_registry: dict[str, SpeechProvider] | None = None


def registry() -> dict[str, SpeechProvider]:
    global _registry
    if _registry is None:
        _registry = {p.id: p for p in (BrowserProvider(), SarvamProvider(), LocalWhisperProvider(), CloudProvider())}  # type: ignore[misc]
    return _registry


def set_registry(r: dict[str, SpeechProvider] | None) -> None:  # used by tests
    global _registry
    _registry = r


def shutdown() -> None:
    close_shared_client()


def default_provider_id() -> str:
    return os.getenv("SPEECH_PROVIDER", DEFAULT_PROVIDER) or DEFAULT_PROVIDER


def wav_info(data: bytes) -> dict | None:
    """Facts read from a PCM WAV header: sample rate, channels, bit depth, seconds. None for any other container -
    WebM/Ogg/MP4 would need a decoder we do not ship, so their sample rate is reported as unknown, never guessed."""
    if len(data) < 44 or data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        return None
    pos, fmt = 12, None
    while pos + 8 <= len(data):
        cid, size = data[pos:pos + 4], struct.unpack_from("<I", data, pos + 4)[0]
        if cid == b"fmt " and pos + 24 <= len(data):
            _tag, channels, rate, byte_rate, _align, bits = struct.unpack_from("<HHIIHH", data, pos + 8)
            fmt = (channels, rate, byte_rate, bits)
        elif cid == b"data":
            if not fmt or not fmt[2]:
                return None
            return {"sample_rate": fmt[1], "channels": fmt[0], "bits_per_sample": fmt[3], "seconds": round(min(size, len(data) - pos - 8) / fmt[2], 3)}
        pos += 8 + size + (size & 1)
    return None


def wav_duration_seconds(data: bytes) -> float | None:
    info = wav_info(data)
    return info["seconds"] if info else None


def list_provider_info() -> list[ProviderInfo]:
    return [p.info() for p in registry().values()]


def pick_server_provider(requested: str | None) -> SpeechProvider:
    """Explicit id, or auto -> SPEECH_PROVIDER env (default: sarvam). A named provider that is not usable is an error:
    there is NO silent fallback to another engine. Only SPEECH_PROVIDER=auto scans (sarvam, local-whisper, cloud)."""
    reg = registry()
    wanted = requested if requested and requested != "auto" else default_provider_id()
    if wanted == "browser":
        raise SpeechError(400, "browser_provider", "Browser speech runs on the device; use the microphone (no upload).")
    if wanted != "auto":
        p = reg.get(wanted)
        if not p:
            raise SpeechError(400, "unknown_provider", f"Unknown speech provider '{wanted}'.")
        if not p.info().available:
            reason = p.info().reason
            code = "provider_unavailable"
            if wanted == "sarvam":
                code = "missing_api_key" if "SARVAM_API_KEY" in reason else "provider_misconfigured"
            raise SpeechError(503, code, reason)
        return p
    for pid in ("sarvam", "local-whisper", "cloud"):
        if pid in reg and reg[pid].info().available:
            return reg[pid]
    raise SpeechError(503, "no_server_provider", "No server-side speech provider is configured. Use browser speech or type the job.")


def transcribe_upload(data: bytes, content_type: str, language: str, provider_id: str | None, use_vocabulary: bool = True,
                      duration_ms: int | None = None, mode: str | None = None, utterance_id: str | None = None,
                      client_sha256: str | None = None, memory: list | None = None, custom: list | None = None) -> Outcome:
    base_type = (content_type or "").split(";")[0].strip().lower()
    if language != AUTO and language not in SUPPORTED_LANGUAGES:
        raise SpeechError(400, "unsupported_language", f"Language '{language}' is not offered. Use auto or one of: {', '.join(SUPPORTED_LANGUAGES)}.")
    if base_type not in ALLOWED_TYPES:
        raise SpeechError(415, "unsupported_audio", f"Audio type '{base_type or 'unknown'}' is not supported. Send webm, ogg, wav, mp4/m4a, mp3 or aac.")
    if len(data) == 0:
        raise SpeechError(400, "empty_recording", "The recording is empty. Nothing was heard - try again.")
    if len(data) > MAX_BYTES:
        raise SpeechError(413, "recording_too_large", f"The recording is larger than {MAX_BYTES // (1024 * 1024)} MB. Record a shorter message.")
    if len(data) < MIN_BYTES:
        raise SpeechError(400, "recording_too_short", "The recording is too short to contain speech. Hold the microphone a little longer.")

    received_sha = hashlib.sha256(data).hexdigest()
    if client_sha256 and client_sha256.strip().lower() != received_sha:  # the bytes that arrived are not the bytes the browser recorded
        raise SpeechError(422, "upload_corrupted", "The uploaded audio does not match what was recorded (it changed in transit). Nothing was sent to the speech service - please try again.")
    too_long = f"The recording is longer than {int(MAX_AUDIO_SECONDS)} seconds. Record a shorter message - nothing was uploaded."
    measured = wav_duration_seconds(data)
    if (duration_ms is not None and duration_ms > MAX_AUDIO_SECONDS * 1000) or (measured is not None and measured > MAX_AUDIO_SECONDS):
        raise SpeechError(413, "audio_too_long", too_long)
    if mode and mode not in SARVAM_MODES:
        raise SpeechError(400, "unsupported_mode", f"Transcription mode '{mode}' is not offered. Use one of: {', '.join(SARVAM_MODES)}.")

    provider = pick_server_provider(provider_id)
    started = time.perf_counter()
    fd, path = tempfile.mkstemp(suffix=ALLOWED_TYPES[base_type], prefix="gb-audio-")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        extra = {"mode": mode} if mode and getattr(provider, "supports_mode", False) else {}
        if getattr(provider, "supports_memory_hints", False):
            extra["memory"] = memory  # only categorised workshop terms are ever turned into hints (vocabulary.memory_hint_terms)
            extra["custom"] = custom
        result = provider.transcribe(path, language, prompt_hint() if use_vocabulary else None, **extra)
    except ProviderUnavailable as e:
        raise SpeechError(503, getattr(e, "code", "provider_unavailable"), str(e)) from e
    except TranscriptionFailed as e:
        raise SpeechError(getattr(e, "status", 502), getattr(e, "code", "transcription_failed"), str(e)) from e
    finally:
        Path(path).unlink(missing_ok=True)
    if not result.text.strip():
        raise SpeechError(422, "no_speech_detected", "No speech was detected in the recording. Try again closer to the microphone.")
    return Outcome(
        transcript=result.text, provider=provider.id, detected_language=result.detected_language,
        confidence=result.confidence, duration_ms=int((time.perf_counter() - started) * 1000),
        warnings=list(result.warnings), corrections=suggest_corrections(result.text, memory),
        model=result.model, mode=result.mode, request_id=result.request_id, language_probability=result.language_probability,
        language_sent=result.language_sent, utterance_id=utterance_id,
        audio={
            "received_bytes": len(data), "received_sha256": received_sha, "content_type_received": base_type,
            "container": ALLOWED_TYPES[base_type].lstrip("."), "duration_ms_reported": duration_ms,
            "sent_bytes": result.sent_bytes, "sent_sha256": result.sent_sha256, "sent_filename": result.sent_filename,
            "sent_content_type": result.sent_content_type,
            "sent_matches_received": (result.sent_sha256 == received_sha) if result.sent_sha256 else None,
            "client_matches_received": True if client_sha256 else None,  # a mismatch is refused above
            "wav": wav_info(data),
        },
    )
