"""Regression tests for findings from the final review of Plan 1."""
from types import SimpleNamespace

import numpy as np


def test_lone_apostrophe_is_not_a_word():
    from phonolens_app import pronunciation, split_words
    assert split_words("He said ' yes ' and don't") == ["He", "said", "yes", "and", "don't"]
    assert [w["word"] for w in pronunciation("He said ' yes '")] == ["He", "said", "yes"]


def test_acronym_primary_stress_on_last_letter():
    from phonolens_app import word_to_phones_stress
    _, st = word_to_phones_stress("GPU")
    marks = [s for s in st if s is not None]
    assert marks[-1] == 1 and all(m == 2 for m in marks[:-1])


def test_acronyms_get_no_stress_check():
    from phonolens_app import wants_stress_check
    assert wants_stress_check("GPU", 3, True, False, 3) is False
    assert wants_stress_check("AI", 2, True, True, 3) is False
    assert wants_stress_check("comfortable", 4, True, False, 3) is True


def _fake_stress_inputs():
    phones = [{"word_index": 0, "start": s, "end": e} for s, e in
              [(0.0, 0.05), (0.05, 0.20), (0.20, 0.25), (0.25, 0.30), (0.30, 0.40), (0.40, 0.45),
               (0.45, 0.50), (0.50, 0.60), (0.60, 0.65), (0.65, 0.70)]]
    word_phones = [["k", "ʌ", "m", "f", "ɝ", "t", "ʌ", "b", "ʌ", "l"]]
    word_stress = [[None, 1, None, None, 0, None, 0, None, 0, None]]
    return np.random.default_rng(0).normal(0, 0.1, 16000).astype(np.float32), ["comfortable"], word_phones, word_stress, phones


def test_pitch_tracker_skipped_when_pitch_weight_is_zero(monkeypatch):
    import phonolens_app as pa

    def boom(*a, **k):
        raise AssertionError("pitch_track must not run when w_pitch is 0")
    monkeypatch.setattr(pa.pc, "pitch_track", boom)
    me = SimpleNamespace(coach_cfg={"stress": {"w_dur": 1.0, "w_energy": 0.5, "w_pitch": 0.0, "margin": 0.9,
                                               "min_syllables_in_sentence": 3}})
    out = pa.Engine._word_stress(me, *_fake_stress_inputs())
    assert out[0] is not None and len(out[0]["prominence"]) == 4
