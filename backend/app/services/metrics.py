"""Speech-evaluation metrics. Pure functions, no network - tested in app/tests/test_metrics.py.

Definitions (also in docs/SARVAM_EVAL.md) - read them before comparing numbers:
  * normalisation: Unicode NFC, lower-case, punctuation removed, whitespace collapsed. Spelling variants of the same
    word (e.g. different transliterations) still count as errors: these metrics measure text identity, not meaning.
  * WER  = word-level edit distance / number of reference words.
  * CER  = edit distance over "characters" / number of reference characters, where a character is a grapheme cluster
    (a base letter plus its combining vowel signs/virama/nukta, joiners included) so that Devanagari and Gujarati are not
    inflated by counting every vowel sign separately. Spaces are ignored. This is an approximation of an akshara.
  * Both can exceed 1.0 when the hypothesis is much longer than the reference.
"""
import re
import unicodedata
from collections import Counter


def normalize(text: str) -> str:
    t = unicodedata.normalize("NFC", text or "").lower()
    t = "".join(ch if (ch.isalnum() or unicodedata.category(ch).startswith("M") or ch in "‌‍" or ch.isspace()) else " " for ch in t)
    return re.sub(r"\s+", " ", t).strip()


def edit_distance(a: list, b: list) -> int:
    if not a:
        return len(b)
    prev = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        cur = [i]
        for j, y in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x != y)))
        prev = cur
    return prev[-1]


def graphemes(text: str) -> list[str]:
    """Grapheme-ish clusters: a base character plus any following combining marks / joiners. Spaces dropped."""
    out: list[str] = []
    join_next = False
    for ch in text:
        if ch.isspace():
            join_next = False
            continue
        if out and (unicodedata.category(ch).startswith("M") or ch in "‌‍" or join_next):
            out[-1] += ch
            join_next = ch == "‍" or ch == "्" or ch == "્"  # ZWJ / virama: the next letter belongs to the cluster
        else:
            out.append(ch)
            join_next = ch == "्" or ch == "્"
    return out


def wer(reference: str, hypothesis: str) -> float:
    r, h = normalize(reference).split(), normalize(hypothesis).split()
    if not r:
        raise ValueError("WER needs a non-empty reference transcript")
    return edit_distance(r, h) / len(r)


def cer(reference: str, hypothesis: str) -> float:
    r, h = graphemes(normalize(reference)), graphemes(normalize(hypothesis))
    if not r:
        raise ValueError("CER needs a non-empty reference transcript")
    return edit_distance(r, h) / len(r)


_LANG_NAMES = {"hindi": "hi", "gujarati": "gu", "english": "en", "marathi": "mr", "bengali": "bn", "tamil": "ta", "telugu": "te",
               "kannada": "kn", "malayalam": "ml", "punjabi": "pa"}


def primary_language(code: str | None) -> str | None:
    if not code:
        return None
    low = code.strip().lower()
    return _LANG_NAMES.get(low) or low.replace("_", "-").split("-")[0] or None


def language_match(expected: str | None, got: str | None) -> bool | None:
    """True/False when both are known, None when there is nothing to compare (not counted either way)."""
    e, g = primary_language(expected), primary_language(got)
    return None if e is None else (g is not None and e == g)


def parse_expected_item(entry: str) -> tuple[str, str | None]:
    """'brake_pad:front' -> ('brake_pad', 'front'); 'oil_change' -> ('oil_change', None)."""
    key, _, placement = entry.partition(":")
    return key.strip(), (placement.strip() or None)


def item_scores(expected: list[str], got: list[str]) -> dict[str, float | bool]:
    """Exact set match plus precision / recall / F1 over item keys."""
    e, g = Counter(expected), Counter(got)
    hit = sum((e & g).values())
    precision = hit / sum(g.values()) if g else (1.0 if not e else 0.0)
    recall = hit / sum(e.values()) if e else 1.0
    f1 = 0.0 if precision + recall == 0 else 2 * precision * recall / (precision + recall)
    return {"exact": e == g, "precision": precision, "recall": recall, "f1": f1}


def detail_match(expected: list[str], got: list[tuple[str, str | None]]) -> bool:
    """Repair DETAILS: right items AND right front/rear placement wherever the expectation names one."""
    want = [parse_expected_item(x) for x in expected]
    if sorted(k for k, _ in want) != sorted(k for k, _ in got):
        return False
    pool = list(got)
    for key, placement in want:
        hit = next((g for g in pool if g[0] == key and (placement is None or g[1] == placement)), None)
        if hit is None:
            return False
        pool.remove(hit)
    return True
