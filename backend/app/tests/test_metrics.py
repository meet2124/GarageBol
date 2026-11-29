"""Evaluation metrics: WER, grapheme-level CER, language match, item/detail scores."""
import pytest

from app.services import metrics


def test_normalisation_ignores_case_and_punctuation_but_keeps_scripts():
    assert metrics.normalize("  Brake, PAD!  change. ") == "brake pad change"
    assert metrics.normalize("બ્રેક પેડ, બદલવું!") == "બ્રેક પેડ બદલવું"
    assert metrics.normalize("क्लच-प्लेट") == "क्लच प्लेट"  # combining marks survive


def test_wer_counts_word_edits_against_the_reference():
    assert metrics.wer("brake pad change", "brake pad change") == 0
    assert metrics.wer("brake pad change", "break pad change") == pytest.approx(1 / 3)  # one substitution
    assert metrics.wer("brake pad change", "brake pad") == pytest.approx(1 / 3)  # one deletion
    assert metrics.wer("brake pad", "brake pad change now") == pytest.approx(1.0)  # two insertions on a 2-word reference
    assert metrics.wer("Brake Pad.", "brake pad") == 0  # case/punctuation are not errors


def test_empty_reference_is_refused_not_scored_as_perfect():
    with pytest.raises(ValueError):
        metrics.wer("", "anything")
    with pytest.raises(ValueError):
        metrics.cer("   ", "anything")


def test_graphemes_keep_indic_syllables_together():
    assert metrics.graphemes("क्लच") == ["क्ल", "च"]  # conjunct = ONE character, vowel-less च = one
    assert metrics.graphemes("बैटरी") == ["बै", "ट", "री"]  # vowel signs attach to their base
    assert metrics.graphemes("બ્રેક") == ["બ્રે", "ક"]
    assert metrics.graphemes("a b") == ["a", "b"]  # spaces are not characters


def test_cer_is_measured_on_grapheme_clusters_for_indic_scripts():
    # 'बैटरी चेक' = 5 clusters (बै ट री चे क); one wrong vowel sign (री -> रि) is ONE error -> 1/5. Counting code points would say 2/9.
    assert metrics.cer("बैटरी चेक", "बैटरि चेक") == pytest.approx(1 / 5)
    assert metrics.cer("क्लच प्लेट", "क्लच प्लेट") == 0
    assert metrics.cer("abc", "abd") == pytest.approx(1 / 3)
    assert metrics.cer("a b c", "abc") == 0  # spaces ignored


def test_cer_and_wer_can_exceed_one():
    assert metrics.wer("a", "a b c d") == 3.0


def test_language_match_compares_the_primary_language_only():
    assert metrics.language_match("hi-IN", "hi-IN") is True
    assert metrics.language_match("gu-IN", "hi-IN") is False
    assert metrics.language_match("Gujarati", "gu") is True  # names and short codes are understood
    assert metrics.language_match("hi-IN", None) is False  # expected a language, engine reported none
    assert metrics.language_match(None, "hi-IN") is None  # nothing expected: not counted either way


def test_item_scores():
    exact = metrics.item_scores(["brake_pad", "oil_change"], ["oil_change", "brake_pad"])
    assert exact == {"exact": True, "precision": 1.0, "recall": 1.0, "f1": 1.0}
    extra = metrics.item_scores(["brake_pad"], ["brake_pad", "brake_problem"])
    assert extra["exact"] is False and extra["precision"] == 0.5 and extra["recall"] == 1.0
    missed = metrics.item_scores(["brake_pad", "oil_change"], ["oil_change"])
    assert missed["recall"] == 0.5 and missed["precision"] == 1.0
    assert metrics.item_scores([], [])["exact"] is True


def test_detail_match_requires_the_right_placement_when_one_is_expected():
    assert metrics.detail_match(["brake_pad:front", "oil_change"], [("brake_pad", "front"), ("oil_change", None)])
    assert not metrics.detail_match(["brake_pad:front"], [("brake_pad", "rear")])  # right item, wrong end of the bike
    assert not metrics.detail_match(["brake_pad:front"], [("brake_pad", None)])
    assert metrics.detail_match(["brake_pad"], [("brake_pad", "front")])  # no placement expected: any is accepted
    assert not metrics.detail_match(["brake_pad", "oil_change"], [("brake_pad", None)])
    assert metrics.parse_expected_item("brake_pad:front") == ("brake_pad", "front")
