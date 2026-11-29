"""Concrete providers: browser (client-side marker), local faster-whisper (optional), cloud OpenAI-compatible (optional).

Nothing here downloads a model or calls the network at import/startup time.
"""
import importlib.util
import json
import mimetypes
import os
import urllib.error
import urllib.request
import uuid
from pathlib import Path

from app.speech.base import (
    AUTO, SUPPORTED_LANGUAGES, ProviderInfo, ProviderUnavailable, TranscriptionFailed, TranscriptionResult,
)


def _lang_code(language: str) -> str | None:
    """'gu-IN' -> 'gu'; 'auto' -> None (let the engine detect)."""
    return None if language == AUTO else language.split("-")[0].lower()


class BrowserProvider:
    """Recognition happens in the user's browser (Web Speech API). The server never sees audio for this provider."""

    id = "browser"

    def info(self) -> ProviderInfo:
        return ProviderInfo(
            id=self.id, label="Browser speech (Web Speech API)", kind="browser", available=True,
            reason="Runs in Chrome/Edge on the device. Availability is decided by the browser, not the server.",
            runs_on="Browser vendor's recognizer (Chrome sends audio to Google's online service)",
            supports_auto_detect=False, supports_code_switching="unknown", server_side=False,
            languages_claimed=SUPPORTED_LANGUAGES,
        )

    def transcribe(self, audio_path: str, language: str, prompt: str | None) -> TranscriptionResult:
        raise ProviderUnavailable("Browser speech runs on the device; it cannot transcribe an uploaded file.")


class LocalWhisperProvider:
    """faster-whisper on the server's CPU. Optional: needs the faster-whisper package and a model."""

    id = "local-whisper"

    def __init__(self, model_name: str | None = None, model_factory=None):
        self.model_name = model_name if model_name is not None else os.getenv("WHISPER_MODEL", "")
        self._factory = model_factory
        self._model = None

    def _importable(self) -> bool:
        if self._factory:
            return True
        try:
            return importlib.util.find_spec("faster_whisper") is not None
        except (ImportError, ValueError):
            return False

    def info(self) -> ProviderInfo:
        if not self.model_name:
            reason, ok = "Not configured. Set WHISPER_MODEL (e.g. 'small') and install faster-whisper; see docs/SPEECH_ENGINE.md.", False
        elif not self._importable():
            reason, ok = "WHISPER_MODEL is set but the 'faster-whisper' package is not installed in this image.", False
        else:
            reason, ok = f"Configured with model '{self.model_name}'. The model loads on first use.", True
        return ProviderInfo(
            id=self.id, label="Local Whisper (faster-whisper)", kind="local", available=ok, reason=reason,
            runs_on="This server's CPU; audio stays on your machine", supports_auto_detect=True,
            supports_code_switching="engine-dependent", server_side=True, languages_claimed=SUPPORTED_LANGUAGES,
        )

    def _load(self):
        if self._model is None:
            if self._factory:
                self._model = self._factory(self.model_name)
            else:
                from faster_whisper import WhisperModel  # type: ignore[import-not-found]

                self._model = WhisperModel(self.model_name, device="cpu", compute_type="int8",
                                           download_root=os.getenv("WHISPER_CACHE", "/data/whisper"))
        return self._model

    def transcribe(self, audio_path: str, language: str, prompt: str | None) -> TranscriptionResult:
        info = self.info()
        if not info.available:
            raise ProviderUnavailable(info.reason)
        try:
            segments, meta = self._load().transcribe(audio_path, language=_lang_code(language), initial_prompt=prompt, vad_filter=True)
            text = " ".join(s.text.strip() for s in segments).strip()
        except Exception as e:  # engine errors vary; never leak internals or audio
            raise TranscriptionFailed(f"Local transcription failed ({type(e).__name__}).") from e
        warnings = []
        detected = getattr(meta, "language", None)
        if language != AUTO and detected and detected != _lang_code(language):
            warnings.append(f"You selected {language} but the engine heard '{detected}'. Retry in another language if the text looks wrong.")
        prob = getattr(meta, "language_probability", None)
        if prob is not None and language == AUTO:
            # language_probability is the engine's language-ID probability, NOT word accuracy, so it is not returned as `confidence`.
            warnings.append(f"Language detected as '{detected}' (language-ID probability {prob:.2f}); this is not a word-accuracy score.")
        return TranscriptionResult(text=text, detected_language=detected, confidence=None, warnings=warnings)


class CloudProvider:
    """Any OpenAI-compatible `/audio/transcriptions` endpoint. Configured only via environment variables."""

    id = "cloud"

    def __init__(self, api_key: str | None = None, base_url: str | None = None, model: str | None = None, timeout: float | None = None, opener=None):
        self.api_key = api_key if api_key is not None else os.getenv("SPEECH_CLOUD_API_KEY", "")
        self.base_url = (base_url if base_url is not None else os.getenv("SPEECH_CLOUD_BASE_URL", "https://api.openai.com/v1")).rstrip("/")
        self.model = model if model is not None else os.getenv("SPEECH_CLOUD_MODEL", "whisper-1")
        self.timeout = timeout if timeout is not None else float(os.getenv("SPEECH_TIMEOUT_SECONDS", "30"))
        self._open = opener or urllib.request.urlopen

    def info(self) -> ProviderInfo:
        ok = bool(self.api_key) and not self.api_key.startswith("your-key")
        return ProviderInfo(
            id=self.id, label="Cloud speech (OpenAI-compatible API)", kind="cloud", available=ok,
            reason="API key configured." if ok else "No SPEECH_CLOUD_API_KEY set - optional; the app works without it.",
            runs_on="Third-party service: recorded audio is uploaded to the configured endpoint",
            supports_auto_detect=True, supports_code_switching="engine-dependent", server_side=True,
            languages_claimed=SUPPORTED_LANGUAGES,
        )

    def transcribe(self, audio_path: str, language: str, prompt: str | None) -> TranscriptionResult:
        info = self.info()
        if not info.available:
            raise ProviderUnavailable(info.reason)
        boundary = uuid.uuid4().hex
        fields = {"model": self.model, "response_format": "verbose_json"}
        if code := _lang_code(language):
            fields["language"] = code
        if prompt:
            fields["prompt"] = prompt
        body = b""
        for k, v in fields.items():
            body += f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
        name = Path(audio_path).name
        ctype = mimetypes.guess_type(name)[0] or "application/octet-stream"
        body += f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: {ctype}\r\n\r\n'.encode()
        body += Path(audio_path).read_bytes() + f"\r\n--{boundary}--\r\n".encode()
        req = urllib.request.Request(
            f"{self.base_url}/audio/transcriptions", data=body, method="POST",
            headers={"Authorization": f"Bearer {self.api_key}", "Content-Type": f"multipart/form-data; boundary={boundary}"},
        )
        try:
            with self._open(req, timeout=self.timeout) as r:
                data = json.load(r)
        except urllib.error.HTTPError as e:
            raise TranscriptionFailed(f"The speech service rejected the request (HTTP {e.code}).") from e
        except TimeoutError as e:
            raise TranscriptionFailed("The speech service timed out.") from e
        except (urllib.error.URLError, OSError, ValueError) as e:
            raise TranscriptionFailed("Could not reach the speech service.") from e
        return TranscriptionResult(
            text=str(data.get("text", "")).strip(), detected_language=data.get("language"), confidence=None,
            warnings=["The cloud service returns no word-accuracy score, so none is shown."],
        )
