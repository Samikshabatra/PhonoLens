import numpy as np

from phonolens_wordchecks import check_stress, prominence, stress_applies, syllable_features

F = lambda d, e, p: {"dur": d, "energy_db": e, "pitch_hz": p}


def test_clear_wrong_stress_flagged():
    prom = prominence([F(4, -30, 150), F(14, -18, 210), F(4, -30, 150)], 1, 1, 1)
    assert check_stress(0, prom, 0.8) == {"expected": 0, "detected": 1, "flagged": True}


def test_close_call_not_flagged():
    prom = prominence([F(10, -20, 180), F(11, -20, 182)], 1, 1, 1)
    assert check_stress(0, prom, 0.8)["flagged"] is False


def test_unvoiced_word_has_no_nan():
    prom = prominence([F(5, -30, None), F(12, -20, None)], 1, 1, 1)
    assert all(np.isfinite(prom))


def test_identical_syllables_not_flagged():
    prom = prominence([F(8, -20, 180)] * 3, 1, 1, 1)
    assert check_stress(1, prom, 0.8)["flagged"] is False


def test_stress_applies_rules():
    assert stress_applies(1, True, True, 3) is False      # "vest"
    assert stress_applies(1, False, False, 3) is False    # "the"
    assert stress_applies(2, False, True, 3) is False     # no primary stress
    assert stress_applies(2, True, True, 3) is True       # single word, 2 syllables
    assert stress_applies(2, True, False, 3) is False     # 2 syllables inside a sentence
    assert stress_applies(4, True, False, 3) is True      # "comfortable" in a sentence


def test_syllable_features_louder_longer_span():
    sr = 16000
    t = np.arange(sr) / sr
    wav = np.concatenate([0.05 * np.sin(2 * np.pi * 150 * t[: sr // 5]),
                          0.5 * np.sin(2 * np.pi * 200 * t[: sr // 2])]).astype(np.float32)
    f0_t = np.arange(0, 0.7, 0.01)
    f0 = np.where(f0_t < 0.2, 150.0, 200.0)
    f = syllable_features(wav, [(0.0, 0.2), (0.2, 0.7)], f0_t, f0)
    assert f[1]["dur"] > f[0]["dur"] and f[1]["energy_db"] > f[0]["energy_db"]
    assert f[1]["pitch_hz"] > f[0]["pitch_hz"]


def test_syllable_features_unvoiced_pitch_is_none():
    wav = np.full(8000, 0.1, dtype=np.float32)
    f = syllable_features(wav, [(0.0, 0.25)], np.arange(0, 0.5, 0.01), np.full(50, np.nan))
    assert f[0]["pitch_hz"] is None
