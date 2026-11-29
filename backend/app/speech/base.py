"""Provider contract. Providers report only what the underlying engine really returned - never invented confidence."""
from dataclasses import dataclass, field
from typing import Protocol

# Languages GarageBol exposes. Listing a language here is NOT a claim that a provider recognises it well.
SUPPORTED_LANGUAGES = ["gu-IN", "hi-IN", "en-IN", "mr-IN", "bn-IN", "ta-IN", "te-IN", "kn-IN", "ml-IN", "pa-IN"]
AUTO = "auto"


class ProviderUnavailable(Exception):
    """Provider is not configured/installed/reachable; message is safe to show to the user."""

    def __init__(self, message: str, code: str = "provider_unavailable"):
        super().__init__(message)
        self.code = code


class TranscriptionFailed(Exception):
    """Provider was reachable but could not transcribe this audio. `code`/`status` say *why*, so the UI never has to guess."""

    def __init__(self, message: str, code: str = "transcription_failed", status: int = 502):
        super().__init__(message)
        self.code, self.status = code, status


@dataclass
class TranscriptionResult:
    text: str
    detected_language: str | None = None  # only when the engine reports one
    confidence: float | None = None  # only when the engine reports one; None means "not provided"
    warnings: list[str] = field(default_factory=list)
    model: str | None = None  # engine/model that produced the text, when the provider knows
    mode: str | None = None  # engine output mode (e.g. Sarvam codemix/transcribe)
    request_id: str | None = None  # the upstream service's request id, for support
    language_probability: float | None = None  # language-ID probability only - NOT a word-accuracy score
    language_sent: str | None = None  # the language code actually sent to the engine ('unknown' = auto-detect)
    sent_bytes: int | None = None  # what was really uploaded to the engine: size, SHA-256, filename, content type
    sent_sha256: str | None = None
    sent_filename: str | None = None
    sent_content_type: str | None = None


@dataclass
class ProviderInfo:
    id: str
    label: str
    kind: str  # browser | local | cloud
    available: bool
    reason: str  # why it is/is not available, in plain words
    runs_on: str  # where audio is processed
    supports_auto_detect: bool
    supports_code_switching: str  # "engine-dependent" | "no" | "unknown" - honest, not marketing
    server_side: bool
    languages_claimed: list[str]
    tested_languages: list[str] = field(default_factory=list)  # stays empty until real audio tests are recorded


class SpeechProvider(Protocol):
    id: str

    def info(self) -> ProviderInfo: ...

    def transcribe(self, audio_path: str, language: str, prompt: str | None) -> TranscriptionResult: ...
