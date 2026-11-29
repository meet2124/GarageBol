"""Sarvam Bulbul text-to-speech (synchronous REST, POST /text-to-speech) - used for the languages a browser cannot speak (Gujarati).

This is a different Sarvam product from Saaras (speech-to-text): different endpoint, models and pricing. The browser never talks
to Sarvam: it asks GarageBol's backend, which holds SARVAM_API_KEY. Rules kept here:
  * The spoken text is never logged (only its length); upstream response bodies are never forwarded.
  * Only languages in SARVAM_TTS_LANGUAGES (default: gu-IN) are accepted, so Hindi/English text is not sent to Sarvam unnecessarily.
  * Audio lives in memory only (no temporary files to clean up). A small in-memory LRU repeats identical requests (Replay)
    without paying for them again; it is lost on restart.
  * Nothing touches the network at import or startup: with no key the app boots and the endpoint answers 503.
"""
import base64
import binascii
import logging
import os
import re
import threading
from collections import OrderedDict
from dataclasses import dataclass

import httpx

from app.speech.sarvam import _usable_key, shared_client

log = logging.getLogger("garagebol.speech.tts")

DEFAULT_URL = "https://api.sarvam.ai/text-to-speech"
DEFAULT_MODEL = "bulbul:v3"
DEFAULT_SPEAKER = "shubh"  # Sarvam's documented default speaker for bulbul:v3; override with SARVAM_TTS_SPEAKER
MAX_CHARS = 600  # a read-back is a few sentences; Sarvam's own REST limit is 2,500
PACE_MIN, PACE_MAX = 0.5, 2.0  # Sarvam's documented range
CACHE_ENTRIES = 16
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


class TtsError(Exception):
    """A failure with a stable code and a message that is safe to show the mechanic."""

    def __init__(self, code: str, message: str, status: int):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


@dataclass
class TtsAudio:
    data: bytes
    content_type: str
    model: str
    cached: bool = False


def clean_text(text: str) -> str:
    """Remove control characters and collapse whitespace. Gujarati script, digits and punctuation are left exactly as they are."""
    return re.sub(r"\s+", " ", _CONTROL.sub(" ", text or "")).strip()


class SarvamTts:
    def __init__(self, api_key: str | None = None, url: str | None = None, model: str | None = None, speaker: str | None = None,
                 timeout: float | None = None, languages: tuple[str, ...] | None = None, client: httpx.Client | None = None):
        env = os.getenv
        self.api_key = (api_key if api_key is not None else env("SARVAM_API_KEY", "")).strip()
        self.url = url or env("SARVAM_TTS_URL", DEFAULT_URL)
        self.model = model or env("SARVAM_TTS_MODEL", DEFAULT_MODEL)
        self.speaker = (speaker or env("SARVAM_TTS_SPEAKER", DEFAULT_SPEAKER)).strip().lower()  # speaker names are lowercase
        self.timeout = timeout if timeout is not None else float(env("SARVAM_TTS_TIMEOUT_SECONDS", "20"))
        langs = languages if languages is not None else tuple(x.strip() for x in env("SARVAM_TTS_LANGUAGES", "gu-IN").split(",") if x.strip())
        self.languages = langs
        self._client = client
        self._cache: OrderedDict[tuple, bytes] = OrderedDict()
        self._lock = threading.Lock()

    # ----- availability -------------------------------------------------------------------------------------------
    def problem(self) -> str | None:
        if not _usable_key(self.api_key):
            return "SARVAM_API_KEY is not set on the server."
        if not self.languages:
            return "No languages are enabled for the server voice (SARVAM_TTS_LANGUAGES is empty)."
        return None

    def info(self) -> dict:
        p = self.problem()
        return {"available": p is None, "reason": p or f"Sarvam {self.model} is configured for {', '.join(self.languages)}.",
                "provider": "sarvam", "model": self.model, "languages": list(self.languages), "max_chars": MAX_CHARS}

    # ----- synthesis ----------------------------------------------------------------------------------------------
    def synthesize(self, text: str, language: str, pace: float | None = None) -> TtsAudio:
        if language not in self.languages:
            raise TtsError("tts_language", f"The server voice does not speak '{language}'. It is used only for: {', '.join(self.languages) or 'nothing'}.", 400)
        text = clean_text(text)
        if not text:
            raise TtsError("tts_empty_text", "There is nothing to read aloud.", 400)
        if len(text) > MAX_CHARS:
            raise TtsError("tts_text_too_long", f"The text is too long to read aloud in one go (maximum {MAX_CHARS} characters).", 400)
        problem = self.problem()
        if problem:
            raise TtsError("tts_not_configured", problem, 503)
        pace = round(min(PACE_MAX, max(PACE_MIN, pace if pace is not None else 1.0)), 2)

        key = (self.model, self.speaker, language, pace, text)
        with self._lock:
            hit = self._cache.get(key)
            if hit is not None:
                self._cache.move_to_end(key)
                return TtsAudio(hit, "audio/wav", self.model, cached=True)

        body = {"text": text, "language_code": language, "model": self.model, "speaker": self.speaker,
                "pace": pace, "output_audio_codec": "wav", "enable_preprocessing": True}
        client = self._client or shared_client()
        try:
            r = client.post(self.url, json=body, headers={"api-subscription-key": self.api_key, "content-type": "application/json"}, timeout=self.timeout)
        except httpx.TimeoutException:
            log.warning("sarvam tts timed out (%d chars)", len(text))
            raise TtsError("tts_timeout", "The Gujarati voice service took too long to answer.", 504) from None
        except httpx.HTTPError as e:
            log.warning("sarvam tts unreachable: %s", type(e).__name__)
            raise TtsError("tts_unreachable", "The Gujarati voice service could not be reached.", 502) from None

        if r.status_code != 200:
            code = _upstream_code(r)
            log.warning("sarvam tts upstream status=%s code=%s (%d chars)", r.status_code, code, len(text))  # never the text, never the body
            if r.status_code in (401, 403):
                raise TtsError("tts_auth", "The speech service rejected the server's API key.", 502)
            if r.status_code == 402:
                raise TtsError("tts_quota", "The speech service account has no credits left.", 502)
            if r.status_code == 429:
                raise TtsError("tts_rate_limited", "The Gujarati voice service is busy. Try again in a moment.", 429)
            if r.status_code in (400, 422):
                raise TtsError("tts_rejected", "The Gujarati voice service did not accept this request (check SARVAM_TTS_MODEL and SARVAM_TTS_SPEAKER).", 502)
            raise TtsError("tts_failed", "The Gujarati voice service had a problem. Try again.", 502)

        try:
            audio = base64.b64decode(r.json()["audios"][0], validate=True)
        except (ValueError, KeyError, IndexError, TypeError, binascii.Error):
            raise TtsError("tts_bad_audio", "The Gujarati voice service returned something that is not audio.", 502) from None
        if audio[:4] != b"RIFF" or audio[8:12] != b"WAVE" or len(audio) < 1000:
            raise TtsError("tts_bad_audio", "The Gujarati voice service returned something that is not audio.", 502)

        with self._lock:
            self._cache[key] = audio
            while len(self._cache) > CACHE_ENTRIES:
                self._cache.popitem(last=False)
        return TtsAudio(audio, "audio/wav", self.model)


def _upstream_code(r: httpx.Response) -> str | None:
    try:
        return str(r.json().get("error", {}).get("code"))  # a short error code only
    except Exception:  # noqa: BLE001 - any malformed body is simply "no code"
        return None


_tts: SarvamTts | None = None


def get_tts() -> SarvamTts:
    global _tts
    if _tts is None:
        _tts = SarvamTts()
    return _tts


def set_tts(p: SarvamTts | None) -> None:
    """Tests inject a provider (with a mocked HTTP transport); None restores the environment-configured one."""
    global _tts
    _tts = p
