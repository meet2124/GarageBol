"""Workshop vocabulary: ONE maintainable place for terms used as ASR hints and for *proposed* transcript fixes.

Design rule: a vocabulary hint is not permission to change what the customer said. `suggest_corrections` returns
proposals only; the original transcript is never modified, and the UI shows the proposal for the mechanic to accept.
"""
from dataclasses import dataclass

from app.services.catalog import CATALOG, VEHICLE_MODELS

# Terms engines often mis-hear -> what they probably meant. Edit here to extend; nothing else hardcodes these.
ASR_CONFUSIONS: dict[str, str] = {
    "break pad": "brake pad",
    "break pads": "brake pads",
    "brek pad": "brake pad",
    "break shoe": "brake shoe",
    "spare plug": "spark plug",
    "spark plugs": "spark plugs",
    "air filtre": "air filter",
    "ear filter": "air filter",
    "clutch late": "clutch plate",
    "chain spoke it": "chain sprocket",
    "carbonator": "carburetor",
    "carbureter": "carburetor",
    "accelerator wire": "accelerator cable",
    "active a": "Activa",
    "splender": "Splendor",
    "pulser": "Pulsar",
    "royal field": "Royal Enfield",
}

# Extra spoken terms not in the extraction catalog (kept for ASR hinting only).
EXTRA_TERMS = [
    "puncture", "tyre replacement", "wheel alignment", "labour charge", "general servicing", "front brake", "rear brake",
    "gear oil", "oil filter", "chain sprocket", "carburetor", "injector", "accelerator cable", "clutch cable",
]


@dataclass(frozen=True)
class Correction:
    heard: str
    suggestion: str
    start: int
    end: int
    reason: str = "Common mis-hearing of a workshop term"


def hint_terms() -> list[str]:
    terms = [c.labels["en"] for c in CATALOG] + list(VEHICLE_MODELS) + EXTRA_TERMS
    return list(dict.fromkeys(t for t in terms if t))


def prompt_hint(max_chars: int = 400) -> str:
    """Short priming text for engines that accept one (e.g. Whisper `initial_prompt`). Biases, never rewrites."""
    out = "Two-wheeler garage job card: " + ", ".join(hint_terms()) + "."
    return out[:max_chars]


def suggest_corrections(transcript: str) -> list[Correction]:
    low = transcript.lower()
    found: list[Correction] = []
    for heard, fix in sorted(ASR_CONFUSIONS.items(), key=lambda kv: -len(kv[0])):
        start = low.find(heard)
        while start != -1:
            end = start + len(heard)
            original = transcript[start:end]
            overlaps = any(not (end <= c.start or start >= c.end) for c in found)
            if original != fix and not overlaps:
                found.append(Correction(original, fix, start, end))
            start = low.find(heard, end)
    return sorted(found, key=lambda c: c.start)
