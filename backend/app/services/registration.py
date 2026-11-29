"""Registration-number service: parse what was *said*, report what is certain, never invent a character.

Wraps the deterministic plate extractor with a structured, editable result so the UI can show the original spoken
text next to the normalised plate and let the mechanic correct it. A plate is `valid` only if it matches
SS DD AAA NNNN (state code from the RTO whitelist); anything else stays `invalid`/`partial` and is never auto-saved.
"""
import re
from dataclasses import dataclass, field

from app.services.catalog import STATE_CODES
from app.services.extraction import _PARTIAL_RE, _plate_text, find_registration, format_registration

_FULL = re.compile(r"([A-Z]{2})(\d{2})([A-Z]{1,3})(\d{4})")


@dataclass
class RegistrationParse:
    status: str  # valid | invalid | partial | missing | ambiguous
    original: str  # exactly what was said/typed
    normalized: str | None = None  # compact, e.g. GJ05AB1234 (only when valid)
    formatted: str | None = None  # GJ 05 AB 1234
    interpreted: str | None = None  # best-effort reading of the spoken text, shown for editing (may be wrong/incomplete)
    parts: dict[str, str] = field(default_factory=dict)
    problems: list[str] = field(default_factory=list)
    editable: bool = True
    confidence: str = "high"  # high | check: rebuilt from spoken words, so the mechanic should verify it


def parse_registration(text: str) -> RegistrationParse:
    original = text.strip()
    reg = find_registration(original)
    if reg.status == "ambiguous":
        return RegistrationParse("ambiguous", original, interpreted=reg.raw, problems=[f"More than one vehicle number was heard: {reg.raw}. Say or type the right one."])
    if reg.status == "ok" and reg.value:
        m = _FULL.fullmatch(reg.value)
        assert m
        return RegistrationParse(
            "valid", original, reg.value, format_registration(reg.value), format_registration(reg.value),
            dict(zip(("state", "district", "series", "number"), m.groups())), confidence=reg.confidence,
        )
    squashed = _plate_text(original)
    m = _PARTIAL_RE.search(squashed)
    if m:
        state, district, series, number = (re.sub(r"\s+", "", g) for g in m.groups())
        problems = []
        if state not in STATE_CODES:
            problems.append(f"'{state}' is not a valid state/UT code.")
        if len(number) != 4:
            problems.append(f"The last part needs exactly 4 digits; heard {len(number)}.")
        if len(district) not in (1, 2):
            problems.append("District code needs 1-2 digits.")
        return RegistrationParse(
            "invalid" if state not in STATE_CODES or len(number) > 4 else "partial", original,
            interpreted=" ".join(x for x in (state, district, series, number) if x),
            parts={"state": state, "district": district, "series": series, "number": number},
            problems=problems or ["Could not validate this number."],
        )
    return RegistrationParse("missing", original, problems=["No vehicle number heard."])
