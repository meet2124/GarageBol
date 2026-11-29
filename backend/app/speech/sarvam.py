"""Sarvam AI Saaras v4 speech-to-text (synchronous REST, POST /speech-to-text).

The browser never talks to Sarvam: audio goes to GarageBol's backend, which holds SARVAM_API_KEY. Every failure
is mapped to a specific, user-safe error code - upstream response bodies are never forwarded or logged.
Nothing here touches the network at import or startup, so the app boots (and the demo runs) with no key.
"""
import hashlib
import json
import logging
import os
from pathlib import Path

import httpx

from app.services.vocabulary import SARVAM_MAX_KEYTERMS, sarvam_keyterms
from app.speech.base import (
    AUTO, SUPPORTED_LANGUAGES, ProviderInfo, ProviderUnavailable, TranscriptionFailed, TranscriptionResult,
)

log = logging.getLogger("garagebol.speech.sarvam")

DEFAULT_URL = "https://api.sarvam.ai/speech-to-text"
MODES = ("codemix", "transcribe")  # the two output modes GarageBol exposes (Sarvam also has translate/verbatim/translit)
MAX_AUDIO_SECONDS = 30  # Sarvam's synchronous REST limit; longer audio needs their Batch API
UNKNOWN = "unknown"  # Sarvam's "detect the language for me"
_CONTENT_TYPES = {
    ".webm": "audio/webm", ".ogg": "audio/ogg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".mp3": "audio/mpeg", ".aac": "audio/aac",
}

_client: httpx.Client | None = None


def shared_client() -> httpx.Client:
    """One pooled client for the whole process (connection reuse), created lazily and closed on shutdown."""
    global _client
    if _client is None:
        _client = httpx.Client(timeout=30)
    return _client


def close_shared_client() -> None:
    global _client
    if _client is not None:
        _client.close()
        _client = None


def _usable_key(key: str) -> bool:
    k = key.strip()
    return bool(k) and not k.lower().startswith(("your-", "changeme", "<"))


class SarvamProvider:
    id = "sarvam"

    def __init__(self, api_key: str | None = None, url: str | None = None, model: str | None = None, mode: str | None = None,
                 timeout: float | None = None, client: httpx.Client | None = None):
        env = os.getenv
        self.api_key = (api_key if api_key is not None else env("SARVAM_API_KEY", "")).strip()
        self.url = url or env("SARVAM_API_URL", DEFAULT_URL)
        self.model = model or env("SARVAM_MODEL", "saaras:v4")
        self.mode = (mode or env("SARVAM_MODE", "codemix")).strip().lower()
        self.timeout = timeout if timeout is not None else float(env("SARVAM_TIMEOUT_SECONDS", "30"))
        self._client = client  # tests inject an httpx client with a MockTransport; production uses the shared one
        self.supports_mode = True
        self.supports_memory_hints = True

    # ----- availability -------------------------------------------------------------------------------------------
    def _config_problem(self) -> str | None:
        if not _usable_key(self.api_key):
            return "SARVAM_API_KEY is not set. Add your Sarvam key to the backend environment (see docs/SPEECH_ENGINE.md)."
        if self.mode not in MODES:
            return f"SARVAM_MODE must be one of {', '.join(MODES)} (got '{self.mode}')."
        return None

    def info(self) -> ProviderInfo:
        problem = self._config_problem()
        return ProviderInfo(
            id=self.id, label=f"Sarvam {self.model} (server)", kind="cloud", available=problem is None,
            reason=problem or f"API key configured. Model {self.model}, default mode {self.mode}; language follows the UI choice (Auto = unknown).",
            runs_on="Sarvam AI (third party): recorded audio is uploaded from this app's server to api.sarvam.ai",
            supports_auto_detect=True, supports_code_switching="engine-dependent (codemix mode)", server_side=True,
            languages_claimed=SUPPORTED_LANGUAGES,
        )

    # ----- request ------------------------------------------------------------------------------------------------
    @staticmethod
    def _language_for(language: str) -> str:
        """The UI choice is sent as-is; Auto is ALWAYS 'unknown'. No environment default can override either."""
        return UNKNOWN if language == AUTO else language

    def transcribe(self, audio_path: str, language: str, prompt: str | None, mode: str | None = None, memory=None, custom=None) -> TranscriptionResult:
        problem = self._config_problem()
        if problem:
            raise ProviderUnavailable(problem, "missing_api_key" if not _usable_key(self.api_key) else "provider_misconfigured")
        use_mode = (mode or self.mode).lower()
        if use_mode not in MODES:
            raise TranscriptionFailed(f"Unsupported transcription mode '{use_mode}'.", "bad_request", 400)

        path = Path(audio_path)
        audio = path.read_bytes()  # the exact bytes that are uploaded below - hashed so the caller can prove integrity
        form = {"model": self.model, "mode": use_mode, "language_code": self._language_for(language)}
        if prompt is not None:  # prompt=None means the caller turned vocabulary hints off
            terms = sarvam_keyterms(memory=memory, custom=custom)[:SARVAM_MAX_KEYTERMS]
            if terms:
                form["keyterms"] = json.dumps(terms, ensure_ascii=False)
        ctype = _CONTENT_TYPES.get(path.suffix.lower(), "application/octet-stream")
        client = self._client or shared_client()
        try:
            resp = client.post(
                self.url, headers={"api-subscription-key": self.api_key}, data=form,
                files={"file": (path.name, audio, ctype)}, timeout=self.timeout,
            )
        except httpx.TimeoutException as e:
            raise TranscriptionFailed("The speech service took too long to answer. Your recording is kept - try again.", "timeout", 504) from e
        except httpx.HTTPError as e:  # connect/read/protocol errors; never include the exception text (can hold URLs/headers)
            log.warning("Sarvam network failure: %s", type(e).__name__)
            raise TranscriptionFailed("Could not reach the speech service. Check the server's internet connection and try again.", "network_error", 502) from e
        result = self._parse(resp, use_mode)
        result.language_sent = form["language_code"]
        result.sent_bytes, result.sent_sha256 = len(audio), hashlib.sha256(audio).hexdigest()
        result.sent_filename, result.sent_content_type = path.name, ctype
        return result

    # ----- response -----------------------------------------------------------------------------------------------
    def _parse(self, resp: httpx.Response, mode: str) -> TranscriptionResult:
        status = resp.status_code
        if status != 200:
            raise self._error_for(resp)
        try:
            data = resp.json()
        except ValueError as e:
            raise TranscriptionFailed("The speech service sent an unreadable response.", "bad_response", 502) from e
        transcript = data.get("transcript") if isinstance(data, dict) else None
        if not isinstance(transcript, str):
            raise TranscriptionFailed("The speech service sent an unexpected response (no transcript field).", "bad_response", 502)
        lang = data.get("language_code")
        prob = data.get("language_probability")
        rid = data.get("request_id")
        return TranscriptionResult(
            text=transcript.strip(),
            detected_language=lang if isinstance(lang, str) else None,
            confidence=None,  # Sarvam returns no word-accuracy score; language_probability is a different thing
            model=self.model, mode=mode,
            request_id=rid if isinstance(rid, str) else None,
            language_probability=float(prob) if isinstance(prob, (int, float)) and not isinstance(prob, bool) else None,
        )

    @staticmethod
    def _error_for(resp: httpx.Response) -> TranscriptionFailed:
        status = resp.status_code
        try:  # only used to *classify*; the text is never forwarded
            body = resp.text.lower()
        except Exception:  # noqa: BLE001
            body = ""
        log.warning("Sarvam returned HTTP %s", status)
        if status in (401, 403):
            return TranscriptionFailed("The speech service rejected the API key. Check SARVAM_API_KEY on the server.", "invalid_api_key", 502)
        if status == 429:
            return TranscriptionFailed("The speech service is rate-limiting requests. Wait a moment and try again.", "rate_limited", 429)
        if status == 503:
            return TranscriptionFailed("The speech service is overloaded or unavailable. Try again shortly.", "upstream_unavailable", 503)
        if status >= 500:
            return TranscriptionFailed(f"The speech service had an internal error (HTTP {status}). Try again.", "upstream_error", 502)
        if status == 400:
            if "duration" in body and "30" in body:
                return TranscriptionFailed(f"The recording is longer than {MAX_AUDIO_SECONDS} seconds. Record a shorter message.", "audio_too_long", 413)
            if "failed to read the file" in body or "invalid file type" in body or "audio format" in body:
                return TranscriptionFailed("The speech service could not read this recording (corrupt, empty or unsupported format). Record again.", "audio_unreadable", 422)
            return TranscriptionFailed("The speech service rejected the request settings (model, mode or language). Check the server configuration.", "bad_request", 502)
        return TranscriptionFailed(f"The speech service answered with an unexpected status (HTTP {status}).", "bad_response", 502)
