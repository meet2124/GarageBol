import datetime as dt
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, PlainSerializer, field_validator

UTCDatetime = Annotated[
    dt.datetime, PlainSerializer(lambda d: d.isoformat() + ("Z" if d.tzinfo is None else ""), return_type=str)
]
Language = Literal["gu-IN", "hi-IN", "en-IN", "mr-IN", "bn-IN", "ta-IN", "te-IN", "kn-IN", "ml-IN", "pa-IN"]
Placement = Literal["front", "rear"]
ItemKind = Literal["issue", "part", "labour"]
JobStatus = Literal["confirmed", "in_progress", "completed"]


class LocalizedText(BaseModel):
    en: str
    hi: str
    gu: str

    def for_language(self, lang: str) -> str:
        return {"hi-IN": self.hi, "gu-IN": self.gu}.get(lang, self.en)


class Issue(BaseModel):
    code: str
    severity: Literal["blocking", "warning"]
    message: LocalizedText


class DraftItem(BaseModel):
    key: str | None = None
    name: str = Field(min_length=1, max_length=80)
    kind: ItemKind = "issue"
    placement: Placement | None = None
    quantity: int = Field(default=1, ge=1, le=99)
    unit_price: int | None = Field(default=None, ge=0, le=1_000_000)


class DraftJob(BaseModel):
    vehicle_number: str | None = None
    vehicle_model: str | None = Field(default=None, max_length=60)
    items: list[DraftItem] = Field(default_factory=list, max_length=30)
    transcript: str = Field(default="", max_length=2000)
    language: Language | None = None
    status: Literal["draft"] = "draft"
    confirmed: bool = False


class PreviewRequest(BaseModel):
    transcript: str | None = Field(default=None, max_length=2000)
    draft: DraftJob | None = None
    language: Language = "en-IN"


class PreviewResponse(BaseModel):
    draft: DraftJob
    issues: list[Issue]
    can_confirm: bool
    speak: LocalizedText


class InterpretRequest(BaseModel):
    transcript: str = Field(max_length=2000)
    language: Language = "en-IN"
    stage: Literal["idle", "confirming"] = "idle"
    draft: DraftJob | None = None
    vehicle_number: str | None = None  # context for history questions


class InterpretResponse(BaseModel):
    intent: Literal["draft", "confirm", "reject", "update", "unclear", "history", "conflict"]
    draft: DraftJob | None = None
    issues: list[Issue] = []
    can_confirm: bool = False
    speak: LocalizedText
    vehicle_number: str | None = None


class JobCreate(BaseModel):
    client_request_id: str = Field(min_length=8, max_length=64)
    confirmed: bool
    draft: DraftJob


class RepairItemIn(BaseModel):
    id: int | None = None
    name: str = Field(min_length=1, max_length=80)
    kind: ItemKind
    placement: Placement | None = None
    quantity: int = Field(default=1, ge=1, le=99)
    unit_price: int | None = Field(default=None, ge=0, le=1_000_000)
    catalog_key: str | None = None

    @field_validator("name")
    @classmethod
    def _strip(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("name must not be blank")
        return v


class JobUpdate(BaseModel):
    vehicle_model: str | None = Field(default=None, max_length=60)
    notes: str | None = Field(default=None, max_length=2000)
    status: Literal["confirmed", "in_progress"] | None = None
    items: list[RepairItemIn] | None = Field(default=None, max_length=50)


class RepairItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    kind: ItemKind
    placement: Placement | None
    quantity: int
    unit_price: int | None
    catalog_key: str | None
    line_total: int | None = None


class JobOut(BaseModel):
    id: int
    job_number: str
    status: JobStatus
    vehicle_number: str
    vehicle_model: str | None
    transcript: str
    notes: str
    is_demo: bool
    items: list[RepairItemOut]
    created_at: UTCDatetime
    updated_at: UTCDatetime
    completed_at: UTCDatetime | None
    spoken_confirmation: LocalizedText | None = None


class JobSummary(BaseModel):
    id: int
    job_number: str
    status: JobStatus
    vehicle_number: str
    vehicle_model: str | None
    summary: str
    created_at: UTCDatetime
    is_demo: bool


class EstimateLine(BaseModel):
    name: str
    quantity: int
    unit_price: int | None
    line_total: int | None


class Estimate(BaseModel):
    job_id: int
    job_number: str
    garage_name: str
    vehicle_number: str
    vehicle_model: str | None
    status: JobStatus
    reported_issues: list[str]
    parts: list[EstimateLine]
    labour: list[EstimateLine]
    parts_total: int
    labour_total: int
    subtotal: int
    unpriced: list[str]
    is_final_invoice: bool
    blocked_reason: str | None
    prices_are_demo: bool


class VehicleHistory(BaseModel):
    registration: str
    model: str | None
    jobs: list[JobOut]
    summary: LocalizedText


class PriceItemIn(BaseModel):
    key: str = Field(min_length=1, max_length=40, pattern=r"^[a-z0-9_]+$")
    name: str = Field(min_length=1, max_length=80)
    kind: Literal["part", "labour"]
    unit_price: int = Field(ge=0, le=1_000_000)


class PriceItemOut(PriceItemIn):
    is_demo: bool


class GarageOut(BaseModel):
    name: str


class GarageUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class Stats(BaseModel):
    confirmed: int
    in_progress: int
    completed: int
    today: int
    revenue: int | None = None  # whole rupees; only from completed, non-demo, fully priced jobs at the garage's OWN prices
    revenue_jobs: int = 0
    revenue_note: str | None = None  # why there is no revenue figure
