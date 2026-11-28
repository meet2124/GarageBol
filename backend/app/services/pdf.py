"""Estimate / invoice PDF. Built-in PDF fonts have no rupee glyph, so amounts print as 'Rs.'."""
import io

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.schemas.job import Estimate, EstimateLine


def _rs(v: int | None) -> str:
    return "price pending" if v is None else f"Rs. {v:,}"


def _table(title: str, lines: list[EstimateLine]) -> list:
    if not lines:
        return []
    data = [[title, "Qty", "Rate", "Amount"]] + [[l.name, str(l.quantity), _rs(l.unit_price), _rs(l.line_total)] for l in lines]
    t = Table(data, colWidths=[85 * mm, 15 * mm, 35 * mm, 35 * mm])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F1B3D")), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("ALIGN", (1, 0), (-1, -1), "RIGHT"), ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#C9D0E0")),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"), ("FONTSIZE", (0, 0), (-1, -1), 9),
    ]))
    return [t, Spacer(1, 6 * mm)]


def render(est: Estimate, final: bool) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, title=f"{est.job_number} {'invoice' if final else 'estimate'}", leftMargin=15 * mm, rightMargin=15 * mm)
    st = getSampleStyleSheet()
    story: list = [
        Paragraph(est.garage_name, st["Title"]),
        Paragraph(f"<b>{'INVOICE' if final else 'ESTIMATE (not an invoice)'}</b> &nbsp; {est.job_number}", st["Heading3"]),
        Paragraph(f"Vehicle: {est.vehicle_model or 'Model not recorded'} &nbsp; Registration: {est.vehicle_number}", st["Normal"]),
        Spacer(1, 5 * mm),
    ]
    if est.reported_issues:
        story += [Paragraph("Reported issues: " + ", ".join(est.reported_issues), st["Normal"]), Spacer(1, 4 * mm)]
    story += _table("Parts", est.parts) + _table("Labour", est.labour)
    totals = Table(
        [["Parts", _rs(est.parts_total)], ["Labour", _rs(est.labour_total)], ["Subtotal", _rs(est.subtotal)]],
        colWidths=[135 * mm, 35 * mm],
    )
    totals.setStyle(TableStyle([("ALIGN", (1, 0), (1, -1), "RIGHT"), ("FONTNAME", (0, 2), (-1, 2), "Helvetica-Bold")]))
    story.append(totals)
    if est.unpriced:
        story += [Spacer(1, 4 * mm), Paragraph("Price pending for: " + ", ".join(est.unpriced), st["Normal"])]
    if est.prices_are_demo:
        story += [Spacer(1, 6 * mm), Paragraph("<i>Prices come from GarageBol's demonstration price list, not market rates.</i>", st["Italic"])]
    doc.build(story)
    return buf.getvalue()
