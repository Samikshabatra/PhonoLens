"""Word-level checks that sit beside the phone scorer: extra (inserted) sounds and word stress.

Pure functions; no model needed, so they are unit-tested directly.
"""
import numpy as np

import phonolens_core as pc


# =============================================================================
# Extra sounds
# =============================================================================
def find_insertions(canon, word_of, recognised):
    """Inserted sounds the learner added, e.g. the S in "island".

    canon: canonical phones of the whole text; word_of[k]: word index of canon[k];
    recognised: phones the recogniser heard. Kept insertions are
      (a) word-internal: the canonical phones on both sides belong to the same word, or
      (b) a vowel added before a word-initial s + consonant ("ischool"), assigned to that word.
    Insertions at the recording's edges or between words are ignored (too often noise).
    """
    out, ci, n = [], 0, len(canon)
    for c, h in pc.align(canon, recognised):
        if c is not None:
            ci += 1
            continue
        if 0 < ci < n and word_of[ci - 1] == word_of[ci]:
            out.append({"word_index": word_of[ci], "phone": h, "before_pos": ci})
        elif (h in pc.VOWELS and ci < n - 1 and canon[ci] == "s" and canon[ci + 1] not in pc.VOWELS
              and word_of[ci + 1] == word_of[ci] and (ci == 0 or word_of[ci - 1] != word_of[ci])):
            out.append({"word_index": word_of[ci], "phone": h, "before_pos": ci})
    return out


# =============================================================================
# Word stress
# =============================================================================
ENERGY_SCALE_DB = 6.0      # a 6 dB louder syllable counts as one unit of prominence
PITCH_SCALE_ST = 2.0       # two semitones higher counts as one unit


def stress_applies(n_syllables, has_primary, single_word, min_syllables_in_sentence):
    """Whether a word gets a stress check: 2+ syllables with a primary stress, and either the
    text is a single word or the word is long (>= min_syllables_in_sentence syllables)."""
    if n_syllables < 2 or not has_primary:
        return False
    return bool(single_word or n_syllables >= min_syllables_in_sentence)


def syllable_features(wav, spans, f0_times, f0, sr=16000):
    """Duration (s), loudness (dB) and mean pitch (Hz, None if unvoiced) for each vowel span."""
    wav = np.asarray(wav, dtype=np.float64)
    f0_times, f0 = np.asarray(f0_times, dtype=float), np.asarray(f0, dtype=float)
    out = []
    for t0, t1 in spans:
        seg = wav[int(t0 * sr): max(int(t1 * sr), int(t0 * sr) + 1)]
        energy = 10 * np.log10(np.mean(seg ** 2) + 1e-12) if len(seg) else -120.0
        sel = f0[(f0_times >= t0) & (f0_times < t1)]
        sel = sel[np.isfinite(sel) & (sel > 0)]
        out.append({"dur": float(t1 - t0), "energy_db": float(energy),
                    "pitch_hz": float(np.mean(sel)) if len(sel) else None})
    return out


def prominence(feats, w_dur, w_energy, w_pitch):
    """One prominence value per syllable, relative to the word's own average.

    Uses fixed scales (log2 duration ratio, dB / 6, semitones / 2) rather than z-scores, so
    tiny differences between two syllables stay tiny. Missing pitch counts as average; if no
    syllable has pitch, the pitch term is dropped.
    """
    n = len(feats)
    if n == 0:
        return []
    dur = np.array([max(f["dur"], 1e-3) for f in feats])
    en = np.array([f["energy_db"] for f in feats], dtype=float)
    prom = w_dur * np.log2(dur / dur.mean()) + w_energy * (en - en.mean()) / ENERGY_SCALE_DB
    pitch = [f["pitch_hz"] for f in feats]
    voiced = [p for p in pitch if p is not None and np.isfinite(p) and p > 0]
    if voiced:
        st = np.array([12 * np.log2(p / 100.0) if (p is not None and np.isfinite(p) and p > 0) else np.nan
                       for p in pitch])
        st = st - np.nanmean(st)
        prom = prom + w_pitch * np.nan_to_num(st, nan=0.0) / PITCH_SCALE_ST
    return [float(v) for v in np.nan_to_num(prom, nan=0.0, posinf=0.0, neginf=0.0)]


def check_stress(expected, prom, margin):
    """Detected = most prominent syllable; flagged only if it beats the expected one by margin."""
    detected = int(np.argmax(prom))
    flagged = detected != expected and prom[detected] - prom[expected] >= margin
    return {"expected": int(expected), "detected": detected, "flagged": bool(flagged)}
