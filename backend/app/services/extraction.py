"""Deterministic transcript -> structured draft extraction. No network, no API keys.

Design rule: never guess. If the plate is missing/invalid/incomplete the draft is flagged, not "repaired".
"""
import re
from dataclasses import dataclass

from app.schemas.job import DraftItem, DraftJob, Issue, LocalizedText
from app.services import messages
from app.services.catalog import (
    CATALOG,
    CATALOG_BY_KEY,
    DIGIT_WORDS,
    LATIN_LETTER_NAMES,
    LETTER_NAMES,
    REPEAT_WORDS,
    fold,
    PLACEMENT_WORDS,
    SCRIPT_DIGITS,
    SPOKEN_DIGITS,
    STATE_CODES,
    VEHICLE_MODELS,
)

# ---------------------------------------------------------------- registration

_PLATE_RE = re.compile(r"(?<![A-Z0-9])([A-Z]{2})\s*((?:\d\s*){1,2}?)((?:[A-Z]\s*){1,3}?)((?:\d\s*){4})(?!\d)")
_PARTIAL_RE = re.compile(r"(?<![A-Z0-9])([A-Z]{2})\s*((?:\d\s*){1,2}?)((?:[A-Z]\s*){1,3}?)((?:\d\s*){1,5})(?!\d)")
_TOKEN_RE = re.compile(r"[A-Za-z0-9ऀ-ॿ઀-૿]+")


# A plate written out as letters and numerals ("GJ 05 AB 1234", "GJ-05-AB-1234", "GJ05AB1234") needed no interpretation.
_LITERAL_RE = re.compile(r"(?<![A-Za-z0-9])([A-Za-z]{2})[\s\-.]*(\d{2})[\s\-.]*([A-Za-z]{1,3})[\s\-.]*(\d{4})(?!\d)")


@dataclass
class RegResult:
    status: str  # ok | missing | invalid | ambiguous
    value: str | None = None  # compact form, e.g. GJ05AB1234
    raw: str | None = None
    # high = written as letters + numerals; check = rebuilt from spoken words/letter names/script, so the mechanic must verify it
    confidence: str = "high"
    candidates: tuple[str, ...] = ()  # ambiguous: every different valid plate that was heard


def _split_letter_names(tok: str) -> str | None:
    """'जीजे' -> 'GJ': split a script token that is wholly made of spoken letter names (longest match first)."""
    names = sorted(LETTER_NAMES, key=len, reverse=True)
    out, i = [], 0
    while i < len(tok):
        hit = next((n for n in names if tok.startswith(n, i)), None)
        if not hit:
            return None
        out.append(LETTER_NAMES[hit])
        i += len(hit)
    return " ".join(out)


def _plate_text(text: str) -> str:
    out: list[str] = []
    repeat = 1
    for tok in _TOKEN_RE.findall(text.translate(SCRIPT_DIGITS)):
        key = fold(tok)
        if key in REPEAT_WORDS:  # "double five" -> 55
            repeat = REPEAT_WORDS[key]
        elif key in DIGIT_WORDS:
            out.extend([DIGIT_WORDS[key]] * repeat)
            repeat = 1
        elif tok in LETTER_NAMES:
            out.append(LETTER_NAMES[tok])
        elif key in LATIN_LETTER_NAMES:
            out.append(LATIN_LETTER_NAMES[key])
        elif tok.isascii():
            out.append(tok.upper())
        elif (split := _split_letter_names(tok)) is not None:
            out.extend(split.split())
        if key not in REPEAT_WORDS and key not in DIGIT_WORDS:
            repeat = 1
    merged: list[str] = []
    prev_single = False
    for tok in out:  # spoken letters arrive one by one ("G J", "A B"): glue short single-letter runs back together
        single = len(tok) == 1 and tok.isalpha()
        if single and prev_single and len(merged[-1]) < 3:
            merged[-1] += tok
        else:
            merged.append(tok)
        prev_single = single
    return " ".join(merged)


def _squash(s: str) -> str:
    return re.sub(r"\s+", "", s)


def compact_registration(state: str, district: str, series: str, number: str) -> str:
    return f"{state}{_squash(district).zfill(2)}{_squash(series)}{_squash(number)}"


def format_registration(compact: str) -> str:
    m = re.fullmatch(r"([A-Z]{2})(\d{2})([A-Z]{1,3})(\d{4})", compact)
    return " ".join(m.groups()) if m else compact


def _plate_confidence(text: str, compact: str) -> str:
    return "high" if any("".join(m.groups()).upper() == compact for m in _LITERAL_RE.finditer(text)) else "check"


def find_registration(text: str) -> RegResult:
    s = _plate_text(text)
    invalid_raw = None
    valid: list[str] = []
    for m in _PLATE_RE.finditer(s):
        if m.group(1) in STATE_CODES:
            compact = compact_registration(*m.groups())
            if compact not in valid:
                valid.append(compact)
        else:
            invalid_raw = invalid_raw or m.group(0).strip()
    if len(valid) > 1:  # never pick one on the mechanic's behalf
        return RegResult("ambiguous", raw=" / ".join(format_registration(c) for c in valid), candidates=tuple(valid))
    if valid:
        return RegResult("ok", valid[0], confidence=_plate_confidence(text, valid[0]))
    if invalid_raw:
        return RegResult("invalid", raw=invalid_raw)
    for m in _PARTIAL_RE.finditer(s):  # plausible plate with wrong digit count, e.g. "GJ 05 AB 12"
        if m.group(1) in STATE_CODES:
            return RegResult("invalid", raw=m.group(0).strip())
    return RegResult("missing")


def normalise_typed_registration(text: str) -> RegResult:
    """For manually typed plates in the preview form."""
    return find_registration(text)


# ---------------------------------------------------------------- model / items

def find_model(text: str) -> str | None:
    low = text.lower()
    best: tuple[int, str] | None = None
    for canonical, aliases in VEHICLE_MODELS.items():
        for alias in aliases:
            pat = rf"(?<![a-z]){re.escape(alias)}(?![a-z])" if alias.isascii() else re.escape(alias)
            m = re.search(pat, low)
            if m and (best is None or m.start() < best[0]):
                best = (m.start(), canonical)
    return best[1] if best else None


@dataclass
class Match:
    start: int
    key: str
    placement: str | None


def _placement_near(low: str, start: int, end: int, lo: int = 0, hi: int | None = None) -> str | None:
    """Placement word closest to the item, but never reaching past neighbouring items (lo/hi bounds)."""
    before = low[max(lo, start - 30): start]
    found: tuple[int, str] | None = None
    for placement, pat in PLACEMENT_WORDS.items():
        for m in re.finditer(rf"(?<![a-z])(?:{pat})(?![a-z])", before):
            if found is None or m.start() > found[0]:
                found = (m.start(), placement)
    if found:
        return found[1]
    after = low[end: min(end + 14, hi if hi is not None else len(low))]
    for placement, pat in PLACEMENT_WORDS.items():
        if re.search(rf"(?<![a-z])(?:{pat})(?![a-z])", after):
            return placement
    return None


def find_items(text: str) -> list[Match]:
    low = text.lower()
    work = low
    found: list[Match] = []
    spans: list[tuple[int, int, str]] = []
    for item in CATALOG:  # specific patterns first; consumed text is blanked so "brake pad" is not also "brake"
        for m in re.finditer(item.pattern, work, flags=re.IGNORECASE):
            spans.append((m.start(), m.end(), item.key))
            work = work[: m.start()] + " " * (m.end() - m.start()) + work[m.end():]
    spans.sort()
    for n, (start, end, key) in enumerate(spans):
        lo = spans[n - 1][1] if n else 0
        hi = spans[n + 1][0] if n + 1 < len(spans) else None
        found.append(Match(start, key, _placement_near(low, start, end, lo, hi)))
    seen: set[tuple[str, str | None]] = set()
    unique = []
    for m in found:
        if (m.key, m.placement) not in seen:
            seen.add((m.key, m.placement))
            unique.append(m)
    return unique


def make_item(key: str, placement: str | None) -> DraftItem:
    c = CATALOG_BY_KEY[key]
    return DraftItem(key=key, name=c.labels["en"], kind=c.kind, placement=placement)  # type: ignore[arg-type]


# ---------------------------------------------------------------- validation + read-back

def spoken_registration(compact: str, lang: str) -> str:
    m = re.fullmatch(r"([A-Z]{2})(\d{2})([A-Z]{1,3})(\d{4})", compact)
    if not m:
        return compact
    words = SPOKEN_DIGITS[lang]
    say = lambda digits: "-".join(words[int(d)] for d in digits)  # noqa: E731
    state, district, series, number = m.groups()
    return f"{state} {say(district)} {series} {say(number)}"


def _item_label(item: DraftItem, lang: str) -> str:
    base = CATALOG_BY_KEY[item.key].labels[lang] if item.key in CATALOG_BY_KEY and item.name == CATALOG_BY_KEY[item.key].labels["en"] else item.name
    if item.placement:
        base = f"{base}, {messages.raw('placement_' + item.placement, lang)}"
    return f"{item.quantity} × {base}" if item.quantity > 1 else base


def validate(draft: DraftJob, reg: RegResult | None = None) -> list[Issue]:
    issues: list[Issue] = []
    if reg and reg.status == "ambiguous":
        issues.append(Issue(code="ambiguous_registration", severity="blocking", message=messages.msg("plate_ambiguous", options=reg.raw or "")))
    elif reg and reg.status == "invalid":
        issues.append(Issue(code="invalid_registration", severity="blocking", message=messages.msg("bad_registration", raw=reg.raw or "")))
    elif not draft.vehicle_number:
        issues.append(Issue(code="missing_registration", severity="blocking", message=messages.msg("no_vehicle_number")))
    elif not re.fullmatch(r"[A-Z]{2}\d{2}[A-Z]{1,3}\d{4}", draft.vehicle_number) or draft.vehicle_number[:2] not in STATE_CODES:
        issues.append(Issue(code="invalid_registration", severity="blocking", message=messages.msg("bad_registration", raw=draft.vehicle_number)))
    if reg and reg.status == "ok" and reg.confidence == "check" and draft.vehicle_number == reg.value:
        # Insufficient certainty: the number was rebuilt from spoken words. Ask - never assume.
        issues.append(Issue(code="check_registration", severity="warning", message=messages.msg("plate_check", number=format_registration(reg.value or ""))))
    if not draft.items:
        issues.append(Issue(code="missing_items", severity="blocking", message=messages.msg("no_items")))
    if not draft.vehicle_model:
        issues.append(Issue(code="unknown_model", severity="warning", message=messages.msg("unknown_model")))
    return issues


def can_confirm(issues: list[Issue]) -> bool:
    return not any(i.severity == "blocking" for i in issues)


def readback(draft: DraftJob) -> LocalizedText:
    """A short, natural read-back of EXACTLY what is on the job card: the number, the model if known, what was reported
    (complaints) and what was requested (parts/services), then the question. Nothing is added, nothing is priced."""
    parts = {}
    for lang in ("en", "hi", "gu"):
        join = messages.raw("and", lang).join
        low = (lambda s: s[:1].lower() + s[1:]) if lang == "en" else (lambda s: s)  # mid-sentence English labels are not capitalised
        number = spoken_registration(draft.vehicle_number or "", lang)
        first = (messages.raw("rb_vehicle_model", lang).format(model=draft.vehicle_model, number=number) if draft.vehicle_model
                 else messages.raw("rb_vehicle", lang).format(number=number))
        complaints = [i for i in draft.items if i.kind == "issue"]
        work = [i for i in draft.items if i.kind != "issue"]
        sentences = [first]
        if complaints:
            sentences.append(messages.raw("rb_complaints", lang).format(items=join(low(_item_label(i, lang)) for i in complaints)))
        if work:
            sentences.append(messages.raw("rb_work", lang).format(items=join(low(_item_label(i, lang)) for i in work)))
        if not draft.items:
            sentences.append(messages.raw("rb_nothing", lang))
        sentences.append(messages.raw("confirm_question", lang))
        parts[lang] = " ".join(sentences)
    return LocalizedText(**parts)


def speak_for(draft: DraftJob, issues: list[Issue]) -> LocalizedText:
    blocking = [i for i in issues if i.severity == "blocking"]
    return blocking[0].message if blocking else readback(draft)


# ---------------------------------------------------------------- extraction entry points

def build_draft(transcript: str, language: str | None = None) -> tuple[DraftJob, RegResult]:
    reg = find_registration(transcript)
    draft = DraftJob(
        vehicle_number=reg.value,
        vehicle_model=find_model(transcript),
        items=[make_item(m.key, m.placement) for m in find_items(transcript)],
        transcript=transcript.strip(),
        language=language,  # type: ignore[arg-type]
    )
    return draft, reg


# ---------------------------------------------------------------- replies to the read-back

YES = set("haan han haa ha hanji haanji ji yes yeah yep ok okay sahi theek thik correct right barabar bilkul "
          "हाँ हां हा जी सही ठीक बराबर बिलकुल બરાબર હા હાં સાચું સાચુ ઠીક સરસ".split())
NO = set("nahi nahin nhi no nope galat wrong नहीं नही गलत ના નહિ નહીં ખોટું ખોટુ".split())
NEGATION = NO | {"not", "mat"}
REMOVE = re.compile(r"(?<![a-z])(?:remove|delete|hata|hatao|hatado|nikal|nikaal)(?![a-z])|हटा|निकाल|કાઢ|હટાવ", re.I)
HISTORY = re.compile(
    r"pichh?l[ie]\s*baar|last\s*time|previous|pehle\s*kya|पिछली\s*बार|पहले\s*क्या|છેલ્લી\s*વખત|છેલ્લી\s*વાર|history|हिस्ट्री|હિસ્ટરી",
    re.I,
)
_WORD_RE = re.compile(r"[A-Za-z]+|[ऀ-ॿ]+|[઀-૿]+")


def is_history_question(text: str) -> bool:
    return bool(HISTORY.search(text))


@dataclass
class ReplyResult:
    intent: str  # confirm | reject | update | unclear | conflict
    draft: DraftJob
    reg: RegResult | None = None


def apply_reply(transcript: str, draft: DraftJob) -> ReplyResult:
    """Interpret what the mechanic said after the read-back. Only an explicit, short 'yes' confirms."""
    updated = draft.model_copy(deep=True)
    changed = False
    reg = find_registration(transcript)
    if reg.status == "ok" and draft.vehicle_number and reg.value != draft.vehicle_number:
        model = find_model(transcript)
        if find_items(transcript) or (model and model != draft.vehicle_model):
            # A DIFFERENT plate together with new work is a new job, not a correction. Never swap the plate or merge the
            # work into the old draft on the mechanic's behalf; the caller asks which one is meant. (A plate alone is a correction.)
            return ReplyResult("conflict", draft, reg)
    if reg.status == "ok" and reg.value != updated.vehicle_number:
        updated.vehicle_number, changed = reg.value, True
    model = find_model(transcript)
    if model and model != updated.vehicle_model:
        updated.vehicle_model, changed = model, True

    words = [w.lower() for w in _WORD_RE.findall(transcript)]
    negated = any(w in NEGATION for w in words)
    removing = bool(REMOVE.search(transcript))
    for m in find_items(transcript):
        existing = next((i for i in updated.items if i.key == m.key), None)
        family = CATALOG_BY_KEY[m.key].family
        if removing:
            before = len(updated.items)
            updated.items = [i for i in updated.items if i.key != m.key]
            changed = changed or len(updated.items) != before
        elif existing:
            if m.placement and existing.placement != m.placement:
                existing.placement, changed = m.placement, True  # type: ignore[assignment]
        else:
            sibling = next((i for i in updated.items if family and i.key and CATALOG_BY_KEY.get(i.key) and CATALOG_BY_KEY[i.key].family == family), None)
            new = make_item(m.key, m.placement)
            if sibling and negated and m.placement:  # "aage nahi, peeche ka brake pad" corrects the existing brake entry
                updated.items[updated.items.index(sibling)] = new
            else:
                updated.items.append(new)
            changed = True

    if changed:
        updated.transcript = (draft.transcript + " | " + transcript.strip()).strip(" |")
        return ReplyResult("update", updated, reg)

    has_yes = any(w in YES for w in words)
    has_no = any(w in NO for w in words)
    if len(words) <= 6 and has_yes and not has_no:
        return ReplyResult("confirm", updated, reg)
    if len(words) <= 6 and has_no and not has_yes:
        return ReplyResult("reject", updated, reg)
    return ReplyResult("unclear", updated, reg)
