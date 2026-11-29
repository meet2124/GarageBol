"""Upload validation + provider selection for POST /api/speech/transcribe. Audio lives only in a temp file that is always removed."""
import os
import tempfile
import time
from dataclasses import dataclass, field
from pathlib import Path

from app.services.vocabulary import prompt_hint, suggest_corrections
from app.speech.base import (
    AUTO, SUPPORTED_LANGUAGES, ProviderInfo, ProviderUnavailable, SpeechProvider, TranscriptionFailed,
)
from app.speech.providers import BrowserProvider, CloudProvider, LocalWhisperProvider

MAX_BYTES = int(os.getenv("SPEECH_MAX_UPLOAD_BYTES", str(10 * 1024 * 1024)))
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


_registry: dict[str, SpeechProvider] | None = None


def registry() -> dict[str, SpeechProvider]:
    global _registry
    if _registry is None:
        _registry = {p.id: p for p in (BrowserProvider(), LocalWhisperProvider(), CloudProvider())}  # type: ignore[misc]
    return _registry


def set_registry(r: dict[str, SpeechProvider] | None) -> None:  # used by tests
    global _registry
    _registry = r


def list_provider_info() -> list[ProviderInfo]:
    return [p.info() for p in registry().values()]


def pick_server_provider(requested: str | None) -> SpeechProvider:
    """Explicit id, or auto -> SPEECH_PROVIDER env, else the first available server-side provider (local before cloud)."""
    reg = registry()
    wanted = requested if requested and requested != "auto" else os.getenv("SPEECH_PROVIDER", "auto")
    if wanted == "browser":
        raise SpeechError(400, "browser_provider", "Browser speech runs on the device; use the microphone (no upload).")
    if wanted != "auto":
        p = reg.get(wanted)
        if not p:
            raise SpeechError(400, "unknown_provider", f"Unknown speech provider '{wanted}'.")
        if not p.info().available:
            raise SpeechError(503, "provider_unavailable", p.info().reason)
        return p
    for pid in ("local-whisper", "cloud"):
        if pid in reg and reg[pid].info().available:
            return reg[pid]
    raise SpeechError(503, "no_server_provider", "No server-side speech provider is configured. Use browser speech or type the job.")


def transcribe_upload(data: bytes, content_type: str, language: str, provider_id: str | None, use_vocabulary: bool = True) -> Outcome:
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

    provider = pick_server_provider(provider_id)
    started = time.perf_counter()
    fd, path = tempfile.mkstemp(suffix=ALLOWED_TYPES[base_type], prefix="gb-audio-")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        result = provider.transcribe(path, language, prompt_hint() if use_vocabulary else None)
    except ProviderUnavailable as e:
        raise SpeechError(503, "provider_unavailable", str(e)) from e
    except TranscriptionFailed as e:
        raise SpeechError(502, "transcription_failed", str(e)) from e
    finally:
        Path(path).unlink(missing_ok=True)
    if not result.text.strip():
        raise SpeechError(422, "no_speech_detected", "No speech was detected in the recording. Try again closer to the microphone.")
    return Outcome(
        transcript=result.text, provider=provider.id, detected_language=result.detected_language,
        confidence=result.confidence, duration_ms=int((time.perf_counter() - started) * 1000),
        warnings=list(result.warnings), corrections=suggest_corrections(result.text),
    )
