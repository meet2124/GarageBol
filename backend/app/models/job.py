import datetime as dt

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> dt.datetime:
    """Naive UTC timestamp (SQLite drops tzinfo anyway; schemas re-add the 'Z')."""
    return dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)


class Garage(Base):
    __tablename__ = "garages"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80), default="Sample Garage")
    created_at: Mapped[dt.datetime] = mapped_column(DateTime, default=utcnow)


class PriceListItem(Base):
    __tablename__ = "price_list_items"
    __table_args__ = (UniqueConstraint("garage_id", "key"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    garage_id: Mapped[int] = mapped_column(ForeignKey("garages.id"), index=True)
    key: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(80))
    kind: Mapped[str] = mapped_column(String(10))  # part | labour
    unit_price: Mapped[int] = mapped_column(Integer)  # whole rupees
    is_demo: Mapped[bool] = mapped_column(default=True)


class Vehicle(Base):
    __tablename__ = "vehicles"
    id: Mapped[int] = mapped_column(primary_key=True)
    registration: Mapped[str] = mapped_column(String(12), unique=True, index=True)  # compact, e.g. GJ05AB1234
    model: Mapped[str | None] = mapped_column(String(60), nullable=True)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime, default=utcnow)
    jobs: Mapped[list["Job"]] = relationship(back_populates="vehicle")


class Job(Base):
    __tablename__ = "jobs"
    id: Mapped[int] = mapped_column(primary_key=True)
    garage_id: Mapped[int] = mapped_column(ForeignKey("garages.id"), index=True)
    vehicle_id: Mapped[int] = mapped_column(ForeignKey("vehicles.id"), index=True)
    # Idempotency key: the same confirmed draft can never create two jobs.
    client_request_id: Mapped[str] = mapped_column(String(64), unique=True)
    status: Mapped[str] = mapped_column(String(12), default="confirmed", index=True)  # confirmed|in_progress|completed
    transcript: Mapped[str] = mapped_column(Text, default="")
    language: Mapped[str | None] = mapped_column(String(8), nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="")
    is_demo: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime, default=utcnow, index=True)
    updated_at: Mapped[dt.datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)
    completed_at: Mapped[dt.datetime | None] = mapped_column(DateTime, nullable=True)

    vehicle: Mapped[Vehicle] = relationship(back_populates="jobs")
    items: Mapped[list["RepairItem"]] = relationship(
        back_populates="job", cascade="all, delete-orphan", order_by="RepairItem.sort_order"
    )


class RepairItem(Base):
    __tablename__ = "repair_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    job_id: Mapped[int] = mapped_column(ForeignKey("jobs.id", ondelete="CASCADE"), index=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    name: Mapped[str] = mapped_column(String(80))
    kind: Mapped[str] = mapped_column(String(10))  # issue | part | labour
    catalog_key: Mapped[str | None] = mapped_column(String(40), nullable=True)
    placement: Mapped[str | None] = mapped_column(String(8), nullable=True)  # front | rear
    quantity: Mapped[int] = mapped_column(Integer, default=1)
    unit_price: Mapped[int | None] = mapped_column(Integer, nullable=True)  # None = price not known yet

    job: Mapped[Job] = relationship(back_populates="items")
