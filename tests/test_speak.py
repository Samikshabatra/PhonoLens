"""Interview Coach: pure delivery metrics (no model needed)."""
import json

import numpy as np
import pytest

from phonolens_speak import (DEFAULT_CONFIG, clean_word, delivery_report, find_pauses, label_words,
                             least_clear, pace_wpm, pitch_variety, rate)


def W(word, start, end):
    return {"word": word, "start": start, "end": end}


def words_from(text, gap=0.1, dur=0.3, start=0.0):
    out, t = [], start
    for w in text.split():
        out.append(W(w, t, t + dur))
        t += dur + gap
    return out


def test_clean_word_strips_punctuation_and_case():
    assert clean_word(" Um,") == "um"
    assert clean_word("I'm") == "i'm"
    assert clean_word("...") == ""


def test_label_words_marks_fillers_and_phrases():
    ws = words_from("Um so I basically you know built it uh like an app")
    kinds = [w["kind"] for w in label_words(ws)]
    assert kinds == ["filler", "word", "word", "phrase", "phrase", "phrase", "word", "word",
                     "filler", "phrase", "word", "word"]


def test_like_as_a_verb_is_still_counted_but_i_mean_needs_both_words():
    kinds = [w["kind"] for w in label_words(words_from("I mean it"))]
    assert kinds == ["phrase", "phrase", "word"]
    kinds = [w["kind"] for w in label_words(words_from("I meant it"))]
    assert kinds == ["word", "word", "word"]


def test_find_pauses_splits_short_and_long():
    ws = [W("a", 0, 0.3), W("b", 0.5, 0.8), W("c", 1.6, 1.9), W("d", 4.5, 4.8)]
    p = find_pauses(ws, pause_s=0.6, long_s=2.0)
    assert p == [{"after": 1, "seconds": 0.8, "long": False}, {"after": 2, "seconds": 2.6, "long": True}]


def test_pace_counts_only_real_words_over_speaking_time():
    ws = label_words(words_from("um one two three four five six seven eight nine", gap=0.0, dur=0.6))
    assert pace_wpm(ws) == pytest.approx(9 / (6.0 / 60), rel=0.01)   # 90 wpm, the filler not counted
    assert pace_wpm([]) == 0


def test_pitch_variety_semitones():
    flat = np.full(200, 200.0)
    assert pitch_variety(flat) == pytest.approx(0.0, abs=1e-6)
    lively = np.concatenate([np.full(100, 150.0), np.full(100, 300.0)])   # an octave apart
    assert pitch_variety(lively) == pytest.approx(6.0, abs=0.01)
    assert pitch_variety(np.full(10, np.nan)) is None                       # whispered / unvoiced
    assert pitch_variety(np.array([200.0] * 5 + [np.nan] * 300)) is None    # too few voiced frames


def test_rate_bands():
    bands = {"good": [120, 160], "ok": [100, 180]}
    assert rate(140, bands) == "good"
    assert rate(105, bands) == "ok" and rate(175, bands) == "ok"
    assert rate(80, bands) == "work" and rate(200, bands) == "work"


def test_delivery_report_shape_and_no_nan():
    ws = words_from("Hello um my name is Asha and I study computer science at college", gap=0.15)
    for w in ws[5:]:
        w["start"] += 2.5; w["end"] += 2.5
    rep = delivery_report(ws, np.full(400, np.nan), DEFAULT_CONFIG)
    m = rep["metrics"]
    assert set(m) == {"pace", "pauses", "fillers", "variety"}
    assert m["fillers"]["count"] == 1 and m["fillers"]["breakdown"] == {"um": 1}
    assert m["pauses"]["long"] == 1
    assert m["variety"]["value"] is None and m["variety"]["verdict"] == "unknown"
    for k in ("pace", "pauses", "fillers"):
        assert m[k]["verdict"] in ("good", "ok", "work") and m[k]["label"] and m[k]["tip"]
    assert [w["kind"] for w in rep["transcript"]][1] == "filler"
    json.dumps(rep, allow_nan=False)


def test_delivery_report_empty_is_safe():
    rep = delivery_report([], np.array([]), DEFAULT_CONFIG)
    assert rep["metrics"]["pace"]["value"] == 0
    json.dumps(rep, allow_nan=False)


def test_least_clear_picks_lowest_distinct_real_words():
    res = [{"words": [{"word": "the", "score": 10, "ok": False, "respell": "dhuh"},
                      {"word": "Project", "score": 55, "ok": False, "respell": "PRAH-jekt"},
                      {"word": "vest", "score": 40, "ok": False, "respell": "VEST"},
                      {"word": "fine", "score": 92, "ok": True, "respell": "FEYEN"}],
            "phones": [{"word_index": 1, "status": "error", "score": 30, "expected": "ɹ", "heard": "l",
                        "heard_respell": "PLAH-jekt", "tip": "tip r"},
                       {"word_index": 2, "status": "error", "score": 20, "expected": "v", "heard": "w",
                        "heard_respell": "WEST", "tip": "tip v"}]},
           {"words": [{"word": "project", "score": 50, "ok": False, "respell": "PRAH-jekt"}], "phones": []}]
    out = least_clear(res, n=5, min_letters=3)
    assert [o["word"] for o in out] == ["vest", "project"]
    assert out[0]["heard_respell"] == "WEST" and out[0]["tip"] == "tip v"


def test_reading_the_question_back_is_detected():
    from phonolens_speak import is_question_echo
    q = "Tell me about yourself"
    assert is_question_echo(label_words(words_from("tell me about yourself")), q)
    assert is_question_echo(label_words(words_from("um tell me about yourself please")), q)


def test_a_real_answer_that_starts_with_the_question_is_fine():
    from phonolens_speak import is_question_echo
    q = "Tell me about yourself"
    ans = "so tell me about yourself well I am a final year student who builds small apps for farmers"
    assert not is_question_echo(label_words(words_from(ans)), q)
    assert not is_question_echo(label_words(words_from("I like building apps")), "")
