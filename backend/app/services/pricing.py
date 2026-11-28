"""Price list + billing maths. Whole rupees only. Prices are NEVER invented: unknown price stays None."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.job import Garage, Job, PriceListItem
from app.schemas.job import Estimate, EstimateLine

# Demonstration prices for the sample garage - not market prices.
DEMO_PRICES = [
    ("engine_oil", "Engine oil", "part", 350),
    ("brake_pad", "Brake pad", "part", 250),
    ("spark_plug", "Spark plug", "part", 180),
    ("air_filter", "Air filter", "part", 120),
    ("labour", "Labour", "labour", 150),
]


def price_map(db: Session, garage_id: int) -> dict[str, PriceListItem]:
    rows = db.scalars(select(PriceListItem).where(PriceListItem.garage_id == garage_id)).all()
    return {r.key: r for r in rows}


def line_total(quantity: int, unit_price: int | None) -> int | None:
    return None if unit_price is None else quantity * unit_price


def build_estimate(job: Job, garage: Garage, demo_prices: bool) -> Estimate:
    parts, labour, unpriced, issues = [], [], [], []
    for it in job.items:
        if it.kind == "issue":
            issues.append(it.name + (f" ({it.placement})" if it.placement else ""))
            continue
        label = it.name + (f" ({it.placement})" if it.placement else "")
        line = EstimateLine(name=label, quantity=it.quantity, unit_price=it.unit_price, line_total=line_total(it.quantity, it.unit_price))
        (parts if it.kind == "part" else labour).append(line)
        if it.unit_price is None:
            unpriced.append(label)
    parts_total = sum(line.line_total or 0 for line in parts)
    labour_total = sum(line.line_total or 0 for line in labour)

    blocked = None
    if job.status != "completed":
        blocked = "Job is not completed yet - this is an estimate, not a final invoice."
    elif unpriced:
        blocked = "Set a price for: " + ", ".join(unpriced)
    elif not parts and not labour:
        blocked = "Add at least one part or labour line before invoicing."
    return Estimate(
        job_id=job.id, job_number=f"GB-{job.id:04d}", garage_name=garage.name,
        vehicle_number=job.vehicle.registration, vehicle_model=job.vehicle.model, status=job.status,  # type: ignore[arg-type]
        reported_issues=issues, parts=parts, labour=labour,
        parts_total=parts_total, labour_total=labour_total, subtotal=parts_total + labour_total,
        unpriced=unpriced, is_final_invoice=blocked is None, blocked_reason=blocked, prices_are_demo=demo_prices,
    )
