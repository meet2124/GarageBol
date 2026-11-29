from fastapi import APIRouter, File, Form, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.services import vocabulary
from app.services.registration import parse_registration
from app.speech import service
from app.speech.base import SUPPORTED_LANGUAGES
from app.speech.service import SpeechError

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
    languages: list[str]
    max_upload_bytes: int
    note: str


class CorrectionOut(BaseModel):
    heard: str
    suggestion: str
    start: int
    end: int
    reason: str


class TranscribeResponse(BaseModel):
    transcript: str  # exactly what the engine returned - never rewritten
    provider: str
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
        languages=SUPPORTED_LANGUAGES,
        max_upload_bytes=service.MAX_BYTES,
        note="Listed languages are offered in the UI; that is not a guarantee of recognition quality. See docs/SPEECH_ENGINE.md.",
    )


@router.post("/speech/transcribe", response_model=TranscribeResponse)
async def transcribe(audio: UploadFile = File(...), language: str = Form("auto"), provider: str = Form("auto"), use_vocabulary: bool = Form(True)):
    try:
        data = await audio.read(service.MAX_BYTES + 1)
        out = service.transcribe_upload(data, audio.content_type or "", language, provider, use_vocabulary)
    except SpeechError as e:
        return JSONResponse(status_code=e.status, content={"detail": {"code": e.code, "message": e.message}})
    finally:
        await audio.close()
    return TranscribeResponse(
        transcript=out.transcript, provider=out.provider, language_requested=language, detected_language=out.detected_language,
        confidence=out.confidence, duration_ms=out.duration_ms, warnings=out.warnings,
        proposed_corrections=[CorrectionOut(**c.__dict__) for c in out.corrections],
    )


class TranscriptBody(BaseModel):
    transcript: str


@router.post("/speech/corrections", response_model=list[CorrectionOut])
def corrections(body: TranscriptBody) -> list[CorrectionOut]:
    """Proposed fixes for any transcript (including browser-recognised ones). Proposals only - nothing is applied."""
    return [CorrectionOut(**c.__dict__) for c in vocabulary.suggest_corrections(body.transcript[:2000])]


class RegistrationRequest(BaseModel):
    text: str


class RegistrationOut(BaseModel):
    status: str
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
