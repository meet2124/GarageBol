from fastapi import APIRouter, Depends, File, Form, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.services import correction_memory, custom_terms, vocabulary
from app.services.registration import parse_registration
from app.speech import service
from app.speech.base import SUPPORTED_LANGUAGES
from app.speech.service import SpeechError
from app.speech.tts import TtsError, get_tts

router = APIRouter(tags=["speech"])


class ProviderOut(BaseModel):
    id: str
    label: str
    kind: str
    available: bool
    reason: str
    runs_on: str
    supports_auto_detect: bool
    supports_code_switching: str
    server_side: bool
    languages_claimed: list[str]
    tested_languages: list[str]


class ProvidersResponse(BaseModel):
    providers: list[ProviderOut]
    server_transcription_available: bool
    default_provider: str  # SPEECH_PROVIDER; the UI says so when it is configured but unusable (e.g. no API key)
    languages: list[str]
    max_upload_bytes: int
    note: str


class CorrectionOut(BaseModel):
    heard: str
    suggestion: str
    start: int
    end: int
    reason: str
    source: str = "builtin"  # builtin | memory (the mechanic's own saved correction)
    category: str = "term"
    memory_id: int | None = None


class AudioOut(BaseModel):
    """What the server actually received and forwarded - lets the browser verify it is the audio it recorded."""
    received_bytes: int
    received_sha256: str
    content_type_received: str
    container: str
    duration_ms_reported: int | None = None
    sent_bytes: int | None = None
    sent_sha256: str | None = None
    sent_filename: str | None = None
    sent_content_type: str | None = None
    sent_matches_received: bool | None = None
    client_matches_received: bool | None = None
    wav: dict | None = None  # sample rate/channels, only for WAV (other containers: unknown, not guessed)


class TranscribeResponse(BaseModel):
    status: str = "ok"
    utterance_id: str | None = None  # echo of the recording's id: ties this reply to exactly one recording
    language_sent: str | None = None  # the language_code sent to the engine ('unknown' = auto-detect)
    audio: AudioOut | None = None
    transcript: str  # exactly what the engine returned - never rewritten
    provider: str
    model: str | None = None
    mode: str | None = None
    request_id: str | None = None  # the upstream service's id, for support requests
    language_probability: float | None = None  # language-ID probability from the engine - NOT a word-accuracy score
    language_requested: str
    detected_language: str | None
    confidence: float | None  # null = the engine did not provide one
    duration_ms: int
    warnings: list[str]
    proposed_corrections: list[CorrectionOut]


@router.get("/speech/providers", response_model=ProvidersResponse)
def providers() -> ProvidersResponse:
    infos = service.list_provider_info()
    return ProvidersResponse(
        providers=[ProviderOut(**i.__dict__) for i in infos],
        server_transcription_available=any(i.available and i.server_side for i in infos),
        default_provider=service.default_provider_id(),
        languages=SUPPORTED_LANGUAGES,
        max_upload_bytes=service.MAX_BYTES,
        note="Listed languages are offered in the UI; that is not a guarantee of recognition quality. See docs/SPEECH_ENGINE.md.",
    )


@router.post("/speech/transcribe", response_model=TranscribeResponse)
async def transcribe(audio: UploadFile = File(...), language: str = Form("auto"), provider: str = Form("auto"), use_vocabulary: bool = Form(True),
                     duration_ms: int | None = Form(None), mode: str | None = Form(None), db: Session = Depends(get_db),
                     utterance_id: str | None = Form(None, max_length=64), client_sha256: str | None = Form(None, max_length=64)):
    try:
        data = await audio.read(service.MAX_BYTES + 1)
        # the provider call is blocking network I/O: keep it off the event loop
        out = await run_in_threadpool(service.transcribe_upload, data, audio.content_type or "", language, provider, use_vocabulary, duration_ms, mode, utterance_id, client_sha256,
                                  memory=correction_memory.active(db), custom=custom_terms.active(db))
    except SpeechError as e:
        return JSONResponse(status_code=e.status, content={"detail": {"code": e.code, "message": e.message}})
    finally:
        await audio.close()
    return TranscribeResponse(
        model=out.model, mode=out.mode, request_id=out.request_id, language_probability=out.language_probability,
        language_sent=out.language_sent, utterance_id=out.utterance_id, audio=AudioOut(**out.audio),
        transcript=out.transcript, provider=out.provider, language_requested=language, detected_language=out.detected_language,
        confidence=out.confidence, duration_ms=out.duration_ms, warnings=out.warnings,
        proposed_corrections=[CorrectionOut(**c.__dict__) for c in out.corrections],
    )


class TranscriptBody(BaseModel):
    transcript: str


@router.post("/speech/corrections", response_model=list[CorrectionOut])
def corrections(body: TranscriptBody, db: Session = Depends(get_db)) -> list[CorrectionOut]:
    """Proposed fixes for any transcript (including browser-recognised ones). Proposals only - nothing is applied."""
    return [CorrectionOut(**c.__dict__) for c in vocabulary.suggest_corrections(body.transcript[:2000], correction_memory.active(db))]


class RegistrationRequest(BaseModel):
    text: str


class RegistrationOut(BaseModel):
    status: str
    confidence: str = "high"  # high | check (built from spoken words, so the mechanic should verify it)
    original: str
    normalized: str | None
    formatted: str | None
    interpreted: str | None
    parts: dict[str, str]
    problems: list[str]


@router.post("/registration/parse", response_model=RegistrationOut)
def registration(body: RegistrationRequest) -> RegistrationOut:
    parsed = parse_registration(body.text[:300])
    return RegistrationOut(**{k: v for k, v in parsed.__dict__.items() if k != "editable"})


# ------------------------------------------------------------------------------------------------ text-to-speech (Gujarati)
class TtsInfoOut(BaseModel):
    available: bool
    reason: str
    provider: str
    model: str
    languages: list[str]
    max_chars: int


class SynthesizeBody(BaseModel):
    text: str = Field(max_length=5000)
    language: str = Field(max_length=10)
    pace: float | None = None


@router.get("/speech/tts", response_model=TtsInfoOut)
def tts_info() -> TtsInfoOut:
    """Whether the server can speak, and for which languages. Never reveals the key."""
    return TtsInfoOut(**get_tts().info())


@router.post("/speech/synthesize")
async def synthesize(body: SynthesizeBody):
    """Gujarati read-back audio (WAV). The text is not logged; the API key stays on the server."""
    try:
        out = await run_in_threadpool(get_tts().synthesize, body.text, body.language, body.pace)  # blocking network I/O: off the event loop
    except TtsError as e:
        return JSONResponse(status_code=e.status, content={"detail": {"code": e.code, "message": e.message}})
    return Response(content=out.data, media_type=out.content_type, headers={"Cache-Control": "no-store", "X-TTS-Model": out.model, "X-TTS-Cached": "1" if out.cached else "0"})
