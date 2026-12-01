import numpy as np

from phonolens_reading import (band_for, chunk_bounds, classify_words, greedy_with_times,
                               sentence_ends, summarize_reading)

SR = 16000


def test_greedy_with_times_collapses_repeats_and_blanks():
    # frames: blank, a, a, blank, b, b, b, blank, a  (ids: 0 = blank)
    ids = np.array([0, 3, 3, 0, 5, 5, 5, 0, 3])
    lp = np.full((len(ids), 6), -10.0)
    lp[np.arange(len(ids)), ids] = 0.0
    out = greedy_with_times(lp, offset_s=1.0)
    assert [i for i, _ in out] == [3, 5, 3]
    assert [round(t, 2) for _, t in out] == [1.02, 1.08, 1.16]


def test_chunks_cut_at_quiet_points_and_stay_short():
    rng = np.random.default_rng(0)
    speech = lambda s: (0.2 * rng.standard_normal(int(s * SR))).astype(np.float32)
    quiet = lambda s: np.zeros(int(s * SR), dtype=np.float32)
    wav = np.concatenate([speech(12), quiet(0.5), speech(12), quiet(0.5), speech(5)])
    b = chunk_bounds(wav, SR, max_s=20)
    assert all((e - s) / SR <= 20.0 + 1e-6 for s, e in b)
    assert b[0][0] == 0 and b[-1][1] == len(wav)
    assert abs(b[0][1] / SR - 12.25) < 0.3        # cut inside the first pause


def test_chunks_force_a_cut_without_pauses():
    wav = (0.2 * np.random.default_rng(1).standard_normal(45 * SR)).astype(np.float32)
    b = chunk_bounds(wav, SR, max_s=20)
    assert len(b) == 3 and all((e - s) / SR <= 20.0 + 1e-6 for s, e in b)


WP = [["ð", "ʌ"], ["k", "æ", "t"], ["s", "æ", "t"], ["ɑ", "n"], ["ʌ"], ["m", "æ", "t"]]


def test_classify_words_correct_misread_skipped_not_reached():
    # matched[k] = recognised phone for canonical phone k ("-" = not heard)
    heard = ["ð", "ʌ",  "k", "æ", "t",  "-", "-", "-",  "ɑ", "m",  "ʌ",  "-", "-", "-"]
    out = classify_words(WP, heard, leniency=0.5)
    assert [w["status"] for w in out] == ["correct", "correct", "skipped", "correct", "correct", "not_reached"]
    heard2 = ["ð", "ʌ", "k", "ɛ", "p", "s", "æ", "t", "ɑ", "n", "ʌ", "m", "æ", "t"]
    assert [w["status"] for w in classify_words(WP, heard2, 0.5)][1] == "misread"


def test_summary_wcpm_accuracy_and_hesitations():
    words = [{"word": w, "status": s, "start": a, "end": b} for w, s, a, b in [
        ("The", "correct", 0.0, 0.2), ("cat", "correct", 0.3, 0.6), ("sat", "misread", 1.7, 2.0),
        ("on", "correct", 4.5, 4.7), ("a", "skipped", None, None), ("mat", "not_reached", None, None)]]
    s = summarize_reading(words, hesitation_s=0.8, long_pause_s=2.0)
    assert s["reached"] == 5 and s["correct"] == 3
    assert s["accuracy"] == 60
    assert s["wcpm"] == round(3 / (4.7 / 60))
    assert s["hesitations"] == [{"after": 1, "seconds": 1.1}] and s["long_pauses"] == [{"after": 2, "seconds": 2.5}]


def test_align_left_prefers_early_matches_when_reading_stops():
    from phonolens_reading import align_left
    pairs = align_left(["s", "æ", "t", "m", "æ", "t"], ["s", "æ", "t"])
    assert pairs == [("s", "s"), ("æ", "æ"), ("t", "t"), ("m", None), ("æ", None), ("t", None)]


def test_summary_with_nothing_read():
    s = summarize_reading([{"word": "x", "status": "not_reached", "start": None, "end": None}], 0.8, 2.0)
    assert s["correct"] == 0 and s["wcpm"] == 0 and s["accuracy"] == 0


def test_band_for_levels():
    bands = {"6-8": [80, 120], "9-10": [90, 130]}
    assert band_for(130, "6-8", bands) == "on_track"
    assert band_for(100, "6-8", bands) == "building"
    assert band_for(50, "9-10", bands) == "needs_support"
    assert band_for(100, "unknown", bands) is None


def test_sentence_ends_follow_the_app_word_rule():
    assert sentence_ends("Hi, it's 3 o'clock. Go now! Why? ok") == [False, False, True, False, True, True, False]
    assert sentence_ends("") == []


def test_pause_at_a_full_stop_is_not_a_hesitation_but_a_long_one_still_counts():
    W = lambda s, e, end=False: {"word": "w", "status": "correct", "start": s, "end": e, "sentence_end": end}
    words = [W(0.0, 0.3), W(0.4, 0.7, True), W(1.7, 2.0), W(3.1, 3.4, True), W(6.0, 6.3)]
    s = summarize_reading(words, hesitation_s=0.8, long_pause_s=2.0)
    assert s["hesitations"] == [{"after": 2, "seconds": 1.1}]       # inside the second sentence
    assert s["long_pauses"] == [{"after": 3, "seconds": 2.6}]        # long, even at a full stop
