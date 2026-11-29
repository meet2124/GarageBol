import datetime as dt

from sqlalchemy import DateTime, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.job import utcnow


class Correction(Base):
    """One thing the mechanic told GarageBol it got wrong: "heard X, meant Y".

    Local only. Nothing here trains or fine-tunes any model. It is used to (a) PROPOSE fixes on future transcripts,
    (b) show a visible, undoable note when extraction used it, and (c) - only for plain workshop terms the mechanic
    has categorised as part/service/vehicle/term - as recognition hints. Deleting a row removes its effect completely.
    """

    __tablename__ = "corrections"
    __table_args__ = (UniqueConstraint("original_key", "corrected_key"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    original: Mapped[str] = mapped_column(String(80))  # exactly as the engine produced it
    corrected: Mapped[str] = mapped_column(String(80))  # exactly as the mechanic wrote it
    original_key: Mapped[str] = mapped_column(String(80), index=True)  # lower-cased for matching
    corrected_key: Mapped[str] = mapped_column(String(80))
    language: Mapped[str | None] = mapped_column(String(8), nullable=True)
    category: Mapped[str] = mapped_column(String(12), default="other")  # vehicle|part|service|complaint|term|other
    source: Mapped[str] = mapped_column(String(12), default="edit")  # edit | suggestion | manual
    active: Mapped[bool] = mapped_column(default=True)
    use_count: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime, default=utcnow)
    last_used_at: Mapped[dt.datetime] = mapped_column(DateTime, default=utcnow)


class CorrectionEvent(Base):
    """Audit trail of what the mechanic did to their correction memory (created / switched on or off / forgotten / restored /
    a field edited on a job card). Local only. It lets a mistake be reverted (a forgotten correction can be restored from here)
    and can be cleared entirely by the mechanic."""

    __tablename__ = "correction_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    correction_id: Mapped[int | None] = mapped_column(Integer, nullable=True)  # no FK on purpose: the row may be forgotten
    action: Mapped[str] = mapped_column(String(12), index=True)  # created|enabled|disabled|deleted|restored|field_edit
    original: Mapped[str] = mapped_column(String(80))
    corrected: Mapped[str] = mapped_column(String(80))
    language: Mapped[str | None] = mapped_column(String(8), nullable=True)
    category: Mapped[str] = mapped_column(String(12), default="other")
    source: Mapped[str] = mapped_column(String(12), default="edit")
    at: Mapped[dt.datetime] = mapped_column(DateTime, default=utcnow, index=True)


class CustomTerm(Base):
    """A workshop word the mechanic added: a vehicle model, part, service or complaint, with spoken variants (aliases).
    Used to recognise the word in what was said (the item appears on the job card, visible and editable) and, for plain
    terms, as a recognition hint. It never invents a price."""

    __tablename__ = "custom_terms"
    __table_args__ = (UniqueConstraint("category", "name_key"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    category: Mapped[str] = mapped_column(String(10), index=True)  # vehicle | part | service | complaint
    name: Mapped[str] = mapped_column(String(60))
    name_key: Mapped[str] = mapped_column(String(60))
    brand: Mapped[str | None] = mapped_column(String(40), nullable=True)
    aliases: Mapped[str] = mapped_column(String(1200), default="[]")  # JSON list of spoken variants
    active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[dt.datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)
