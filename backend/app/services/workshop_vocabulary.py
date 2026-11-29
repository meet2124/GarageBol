"""Loader for the structured, editable workshop vocabulary (app/data/workshop_vocabulary.json).

The file is DATA, not code: edit it (or point WORKSHOP_VOCABULARY_FILE at your own copy) to add models, terms or known
mis-hearings. Entries are validated; a bad entry is skipped and reported in `Vocabulary.warnings` - it never crashes the
app, and a bad override file falls back to the packaged one. Nothing here talks to the network.
"""
import json
import logging
import os
from dataclasses import dataclass, field
from pathlib import Path

log = logging.getLogger("garagebol.vocabulary")

PACKAGED = Path(__file__).resolve().parent.parent / "data" / "workshop_vocabulary.json"
CATEGORIES = {"vehicle", "part", "service", "complaint", "term"}
MAX_PHRASE = 64


@dataclass(frozen=True)
class VehicleEntry:
    brand: str
    model: str
    aliases: tuple[str, ...]


@dataclass(frozen=True)
class TermEntry:
    en: str
    hinglish: str
    hi: str
    gu: str
    category: str


@dataclass(frozen=True)
class ConfusionEntry:
    heard: str
    meant: str
    lang: str
    category: str


@dataclass(frozen=True)
class Vocabulary:
    version: int
    vehicles: tuple[VehicleEntry, ...]
    terms: tuple[TermEntry, ...]
    confusions: tuple[ConfusionEntry, ...]
    keyterm_priority: tuple[str, ...]
    source: str
    warnings: tuple[str, ...] = field(default_factory=tuple)


def _s(v, limit: int = MAX_PHRASE) -> str | None:
    return " ".join(v.split()) if isinstance(v, str) and v.strip() and len(v.strip()) <= limit else None


def _parse(raw: dict, source: str) -> Vocabulary:
    warn: list[str] = []
    vehicles, terms, confusions = [], [], []
    for i, v in enumerate(raw.get("vehicles", [])):
        brand, model = _s(v.get("brand")), _s(v.get("model"))
        aliases = tuple(dict.fromkeys(a for a in (_s(x) for x in v.get("aliases", [])) if a))
        if brand and model and aliases:
            vehicles.append(VehicleEntry(brand, model, tuple(a.lower() if a.isascii() else a for a in aliases)))
        else:
            warn.append(f"vehicles[{i}] skipped (needs brand, model and at least one alias)")
    for i, t in enumerate(raw.get("terms", [])):
        en = _s(t.get("en"))
        cat = t.get("category") if t.get("category") in CATEGORIES else "term"
        if en:
            terms.append(TermEntry(en, _s(t.get("hinglish")) or en, _s(t.get("hi")) or "", _s(t.get("gu")) or "", cat))
        else:
            warn.append(f"terms[{i}] skipped (needs an English name)")
    for i, c in enumerate(raw.get("confusions", [])):
        heard, meant = _s(c.get("heard")), _s(c.get("meant"))
        if heard and meant and heard.lower() != meant.lower():
            confusions.append(ConfusionEntry(heard, meant, c.get("lang") if c.get("lang") in ("en", "hi", "gu") else "en",
                                             c.get("category") if c.get("category") in CATEGORIES else "term"))
        else:
            warn.append(f"confusions[{i}] skipped (needs different 'heard' and 'meant')")
    priority = tuple(p for p in (_s(x) for x in raw.get("keyterm_priority", [])) if p)
    for w in warn:
        log.warning("workshop vocabulary: %s", w)
    return Vocabulary(int(raw.get("version", 1)), tuple(vehicles), tuple(terms), tuple(confusions), priority, source, tuple(warn))


def load(path: str | os.PathLike | None = None) -> Vocabulary:
    override = path or os.getenv("WORKSHOP_VOCABULARY_FILE")
    if override:
        try:
            return _parse(json.loads(Path(override).read_text(encoding="utf-8")), str(override))
        except (OSError, ValueError, AttributeError, TypeError) as e:
            log.error("Could not use vocabulary file %s (%s); using the packaged vocabulary instead.", override, type(e).__name__)
    return _parse(json.loads(PACKAGED.read_text(encoding="utf-8")), "packaged")


VOCAB = load()
