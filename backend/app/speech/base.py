"""Provider contract. Providers report only what the underlying engine really returned - never invented confidence."""
from dataclasses import dataclass, field
from typing import Protocol

# Languages GarageBol exposes. Listing a language here is NOT a claim that a provider recognises it well.
SUPPORTED_LANGUAGES = ["gu-IN", "hi-IN", "en-IN", "mr-IN", "bn-IN", "ta-IN", "te-IN", "kn-IN", "ml-IN", "pa-IN"]
AUTO = "auto"


class ProviderUnavailable(Exception):
    """Provider is not configured/installed/reachable; message is safe to show to the user."""


class TranscriptionFailed(Exception):
    """Provider was reachable but could not transcribe this audio."""


@dataclass
class TranscriptionResult:
    text: str
    detected_language: str | None = None  # only when the engine reports one
    confidence: float | None = None  # only when the engine reports one; None means "not provided"
    warnings: list[str] = field(default_factory=list)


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
