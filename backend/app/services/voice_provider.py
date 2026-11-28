"""Speech-provider seam.

GarageBol currently does speech-to-text and text-to-speech in the *browser* (Web Speech API), so the server only
ever receives text. This interface exists so a server-side provider (e.g. a hosted STT) can be plugged in later
without touching the extraction/confirmation logic. No provider is wired in today and none is simulated.
"""
from typing import Protocol


class TranscriptionProvider(Protocol):
    name: str

    def transcribe(self, audio: bytes, language: str) -> str: ...


class BrowserOnlyProvider:
    """Marker used by /api/health so the UI can state honestly where speech recognition runs."""

    name = "browser-web-speech-api"

    def transcribe(self, audio: bytes, language: str) -> str:  # pragma: no cover - intentionally unsupported
        raise NotImplementedError("Audio never reaches the server; recognition happens in the browser.")


ACTIVE_PROVIDER: TranscriptionProvider = BrowserOnlyProvider()
