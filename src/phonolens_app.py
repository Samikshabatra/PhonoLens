"""
phonolens_app.py — inference engine, GOP features, Gradio UI and FastAPI backend.

Used by Notebook 3 (Colab) and by server.py (laptop). Requires phonolens_core.py next to it.

    engine = Engine(model_dir=".../phonolens-ft", assets_dir=".../phonolens-app")
    result = engine.analyze(wave_16k_float32, "The thin vest was very warm.")
"""
import json
import os
import re
import subprocess
import tempfile

import numpy as np

import phonolens_core as pc
from phonolens_reading import analyze_reading, band_for, sentence_ends
from phonolens_respell import respell, syllables
import phonolens_speak as speak
from phonolens_wordchecks import (check_stress, find_insertions, prominence, stress_applies,
                                  syllable_features)

COACH_CONFIG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "config", "coach.json")
COACH_DEFAULTS = {"stress": {"w_dur": 1.0, "w_energy": 1.0, "w_pitch": 1.0, "margin": 0.8,
                             "min_syllables_in_sentence": 3}}


READING_CONFIG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "config", "reading.json")


def load_json_config(path):
    """A JSON settings file as a dict ({} if missing)."""
    if not os.path.exists(path):
        return {}
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def load_coach_config(path=COACH_CONFIG):
    """Coach settings (stress weights/margin), falling back to defaults key by key."""
    cfg = {k: dict(v) for k, v in COACH_DEFAULTS.items()}
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            for k, v in json.load(f).items():
                if isinstance(v, dict):
                    cfg.setdefault(k, {}).update(v)
    return cfg

SR = 16000
FRAME_S = 0.02                 # wav2vec2: one output frame per 20 ms
TOP_K_SUBS = 5                 # competitor phones tried per position for GOP
# Speech gate. On silence or room noise the recogniser hears no phones, yet the scorer still
# gives each "dropped" phone a middling score (~60/100 overall), so we refuse to score instead.
MIN_HEARD_RATIO = 0.25         # recognised phones / expected phones below this = no speech
MIN_MATCH_RATIO = 0.25         # expected phones heard exactly below this = a different sentence
# A Rule-B flag is shown as an "error" only when the phone scorer (0-100) agrees it is weak.
ERROR_SCORE_SUBSTITUTION = 75
ERROR_SCORE_DELETION = 50
WORD_TRIM_FLOOR_DB = -40       # frames this far below the loudest frame count as silence at word edges

# Reference voices for "hear the correct pronunciation" (Microsoft neural TTS via edge-tts).
TTS_VOICES = {"female": "en-IN-NeerjaNeural", "male": "en-IN-PrabhatNeural"}
TTS_RATES = {"normal": "+0%", "slow": "-30%"}
TTS_CACHE_MAX = 200

PROMPTS = [
    "The thin vest was very warm.",
    "This is the third Thursday of the month.",
    "Zebras at the zoo were very lazy.",
    "She sells sea shells on the seashore.",
    "The cat sat on a bad mat.",
    "Please wait at the gate for the boat.",
    "We were worried about the weather.",
    "Measure the pleasure of the treasure.",
]

FEATURES_GOP = ["gop_sub", "gop_del", "peak_lp", "mean_lp", "comp_peak", "dur", "rec_match",
                "is_vowel", "phone_id"]
FEATURES_CLASSICAL = ["zF1", "zF2", "formant_dev", "dur_ratio"]


# =============================================================================
# Pitch (fast) — used only to choose the formant analysis ceiling
# =============================================================================
def median_f0_fast(x, sr=SR):
    import librosa
    x = np.asarray(x, dtype=np.float32)
    if len(x) < sr * 0.1:
        return np.nan
    f0 = librosa.yin(x, fmin=60, fmax=400, sr=sr, frame_length=1024, hop_length=160)
    rms = librosa.feature.rms(y=x, frame_length=1024, hop_length=160)[0][:len(f0)]
    voiced = rms > 0.3 * rms.max()
    return float(np.median(f0[voiced])) if voiced.any() else np.nan


# =============================================================================
# GOP: CTC likelihood-ratio goodness of pronunciation
# =============================================================================
def ctc_nll(lp, seqs, device="cpu"):
    """Negative log-likelihood of each label sequence under the CTC posteriorgram lp (T, C)."""
    import torch
    T = lp.shape[0]
    B = len(seqs)
    x = torch.as_tensor(lp, dtype=torch.float32, device=device).unsqueeze(1).expand(T, B, lp.shape[1]).contiguous()
    lens = torch.tensor([len(s) for s in seqs], dtype=torch.long)
    flat = torch.tensor([t for s in seqs for t in s] or [1], dtype=torch.long)
    if lens.sum() == 0:
        flat = flat[:0]
    nll = torch.nn.functional.ctc_loss(x, flat, torch.full((B,), T, dtype=torch.long), lens,
                                       blank=0, reduction="none", zero_infinity=True)
    return nll.detach().cpu().numpy()


def gop_ctc(lp, canon_ids, spans, device="cpu", top_k=TOP_K_SUBS):
    """Alignment-free GOP from CTC likelihood ratios.

    gop_sub[k] = min over competitor phones q of  NLL(canon with k->q) - NLL(canon)
    gop_del[k] = NLL(canon without k) - NLL(canon)
    Positive = the canonical phone explains the audio better (well pronounced);
    negative = another phone, or nothing, explains it better (likely mispronounced).
    Competitors are the top_k phones with the highest posterior inside phone k's span.
    """
    N = len(canon_ids)
    seqs, owner = [list(canon_ids)], []
    for k in range(N):
        seqs.append(canon_ids[:k] + canon_ids[k + 1:]); owner.append(("del", k, None))
    best_q = []
    for k in range(N):
        s0, s1 = spans[k] if spans else (0, lp.shape[0] - 1)
        peak = lp[s0:s1 + 1, 1:].max(axis=0)                     # per phone (excl. blank)
        order = [q + 1 for q in np.argsort(-peak) if q + 1 != canon_ids[k]][:top_k]
        for q in order:
            seqs.append(canon_ids[:k] + [q] + canon_ids[k + 1:]); owner.append(("sub", k, q))
    nll = ctc_nll(lp, seqs, device)
    base = nll[0]
    gop_del = np.full(N, np.nan)
    gop_sub = np.full(N, np.inf)
    best = [None] * N
    for (kind, k, q), v in zip(owner, nll[1:]):
        d = v - base
        if kind == "del":
            gop_del[k] = d
        elif d < gop_sub[k]:
            gop_sub[k] = d; best[k] = q
    return gop_sub, gop_del, best


# =============================================================================
# Per-phone features (shared by training, evaluation, fairness check and the app)
# =============================================================================
def phone_features(lp, canon, wav=None, rec=None, norms=None, formant_kw=None, device="cpu",
                   with_formants=True):
    """lp: (T, 40) log-probs from the fine-tuned model; canon: list of phones.
    Returns a list of dicts, one per canonical phone."""
    ids = [pc.PH2ID[p] for p in canon]
    spans = pc.ctc_forced_align(lp, ids, blank=0)
    if rec is None:
        rec = [pc.ID2PH[i] for i in pc.ctc_greedy(lp.argmax(-1), blank=0)]
    rec_per = pc.realised_per_canonical(canon, rec)
    gop_sub, gop_del, best = gop_ctc(lp, ids, spans, device)

    rows = []
    for k, p in enumerate(canon):
        s0, s1 = spans[k] if spans else (np.nan, np.nan)
        if spans:
            seg = lp[s0:s1 + 1]
            peak = float(seg[:, ids[k]].max())
            mean = float(np.log(np.mean(np.exp(seg[:, ids[k]]))))
            comp = seg[:, 1:].copy(); comp[:, ids[k] - 1] = -np.inf
            comp_peak = float(comp.max())
            dur = int(s1 - s0 + 1)
        else:
            peak = mean = comp_peak = np.nan; dur = np.nan
        rows.append({"pos": k, "phone": p, "phone_id": ids[k], "is_vowel": int(p in pc.VOWELS),
                     "heard": rec_per[k], "rec_match": int(rec_per[k] == p),
                     "gop_sub": float(gop_sub[k]) if np.isfinite(gop_sub[k]) else np.nan,
                     "gop_del": float(gop_del[k]), "best_competitor": pc.ID2PH.get(best[k], None),
                     "peak_lp": peak, "mean_lp": mean, "comp_peak": comp_peak, "dur": dur,
                     "start": float(s0 * FRAME_S) if spans else np.nan,
                     "end": float((s1 + 1) * FRAME_S) if spans else np.nan,
                     "F1": np.nan, "F2": np.nan, "zF1": np.nan, "zF2": np.nan,
                     "formant_dev": np.nan, "dur_ratio": np.nan})

    # ---- classical acoustic features for vowels ----
    if with_formants and wav is not None and spans:
        kw = dict(formant_kw or {})
        t, F, _ = pc.track_formants(np.asarray(wav, dtype=np.float64), SR, median_f0_fast(wav), **kw)
        vidx = [r["pos"] for r in rows if r["phone"] in pc.MONOPHTHONGS and r["dur"] >= 2]
        for k in vidx:
            f1, f2, _ = pc.segment_formants(t, F, rows[k]["start"], rows[k]["end"])
            rows[k]["F1"], rows[k]["F2"] = float(f1), float(f2)
        ok = [k for k in vidx if 150 <= rows[k]["F1"] <= 1200 and 500 <= rows[k]["F2"] <= 3500]
        if len(ok) >= 3:                                       # Lobanov within the utterance
            F12 = np.array([[rows[k]["F1"], rows[k]["F2"]] for k in ok])
            mu, sd = F12.mean(0), F12.std(0)
            sd[sd == 0] = 1
            for k, (z1, z2) in zip(ok, (F12 - mu) / sd):
                rows[k]["zF1"], rows[k]["zF2"] = float(z1), float(z2)
    if norms:
        for r in rows:
            v = norms.get("vowels", {}).get(r["phone"])
            if v and np.isfinite(r["zF1"]):
                r["formant_dev"] = float(np.hypot((r["zF1"] - v["zF1"]) / v["zF1_sd"],
                                                  (r["zF2"] - v["zF2"]) / v["zF2_sd"]))
            d = norms.get("durations", {}).get(r["phone"])
            if d and np.isfinite(r["dur"]):
                r["dur_ratio"] = float(r["dur"] / d)
    return rows


def evidence(row):
    """Single 'how sure are we this phone is right' number used for thresholds."""
    vals = [v for v in (row["gop_sub"], row["gop_del"]) if v is not None and np.isfinite(v)]
    return min(vals) if vals else np.nan


def flag_strict(row):
    """Rule A: flag whenever the recognised phone differs from the canonical one."""
    return row["heard"] != row["phone"]


def flag_indian(row, thresholds, accept=pc.INDIAN_ENGLISH_ACCEPT):
    """Rule B (Indian-English-aware): flag only if
       (1) the recognised phone differs and the pair is not a standard Indian-English realisation, AND
       (2) the GOP evidence is worse than what 90% of fluent Indian-English speakers produce
           for that phone (per-phone threshold learned from IndicTTS)."""
    if row["heard"] == row["phone"] or (row["phone"], row["heard"]) in accept:
        return False
    thr = thresholds.get(row["phone"], thresholds.get("_global", 0.0))
    ev = evidence(row)
    return bool(np.isfinite(ev) and ev < thr)


# =============================================================================
# Engine
# =============================================================================
class Engine:
    def __init__(self, model_dir, assets_dir=None, device=None):
        import torch
        from transformers import Wav2Vec2FeatureExtractor, Wav2Vec2ForCTC
        self.torch = torch
        self.device = device or ("cuda" if torch.cuda.is_available() else "cpu")
        self.fe = Wav2Vec2FeatureExtractor.from_pretrained(model_dir)
        self.model = Wav2Vec2ForCTC.from_pretrained(model_dir).to(self.device).eval()
        self.scorer, self.norms, self.thresholds, self.formant_kw = None, None, {"_global": 0.0}, {}
        self.coach_cfg = load_coach_config()
        if assets_dir and os.path.isdir(assets_dir):
            j = lambda n: os.path.join(assets_dir, n)
            if os.path.exists(j("scorer.joblib")):
                import joblib
                self.scorer = joblib.load(j("scorer.joblib"))
            if os.path.exists(j("norms.json")):
                self.norms = json.load(open(j("norms.json"), encoding="utf-8"))
            if os.path.exists(j("thresholds.json")):
                self.thresholds = json.load(open(j("thresholds.json"), encoding="utf-8"))
            if os.path.exists(j("formant_config.json")):
                self.formant_kw = json.load(open(j("formant_config.json")))

    def log_probs(self, wav):
        torch = self.torch
        with torch.no_grad():
            b = self.fe([np.asarray(wav, dtype=np.float32)], sampling_rate=SR, return_tensors="pt")
            with torch.autocast("cuda", dtype=torch.float16, enabled=(self.device == "cuda")):
                logits = self.model(b.input_values.to(self.device)).logits
            return torch.log_softmax(logits.float(), -1)[0].cpu().numpy()

    def score_rows(self, rows):
        """Human-like 0-2 accuracy score per phone (trained on speechocean762)."""
        if self.scorer is None:
            ev = np.array([evidence(r) for r in rows], dtype=float)
            return np.clip(2 / (1 + np.exp(-np.nan_to_num(ev, nan=0.0))), 0, 2)
        import pandas as pd
        cols = self.scorer["features"]
        X = pd.DataFrame([{c: r.get(c, np.nan) for c in cols} for r in rows])[cols].astype(float)
        return np.clip(self.scorer["model"].predict(X), 0, 2)

    def analyze(self, wav, text, alternatives=None):
        """Analyse a recording of `text`. For a single-word text, `alternatives` (ARPAbet strings
        with stress digits) are accepted pronunciations: each is scored, the best is returned."""
        words = split_words(text)
        if not alternatives or len(words) != 1:
            return self._analyze(wav, text)
        forms = [None] + [pc.arpabet_to_phones_stress(a.split()) for a in alternatives]
        results = [self._analyze(wav, text, form) for form in forms if form is None or form[0]]
        ok = [r for r in results if "error" not in r]
        if not ok:
            return results[0]
        best = max(ok, key=lambda r: r["overall"])
        best["pron_used"] = best["words"][0]["respell"]
        return best

    def _analyze(self, wav, text, pron=None):
        """pron: optional (phones, stress) overriding the dictionary form of a single-word text."""
        wav = np.asarray(wav, dtype=np.float32)
        if wav.ndim > 1:
            wav = wav.mean(axis=1)
        if len(wav) < 0.5 * SR:
            return {"error": "The recording is too short. Please read the whole sentence."}
        if np.abs(wav).max() < 1e-4:
            return {"error": "The recording is silent. Check your microphone."}
        if np.abs(wav).max() > 0:
            wav = wav / np.abs(wav).max() * 0.9
        words = split_words(text)
        word_ps = [pron] if (pron and len(words) == 1) else [word_to_phones_stress(w) for w in words]
        word_phones = [ph for ph, _ in word_ps]
        word_stress = [st for _, st in word_ps]
        canon = [p for ph in word_phones for p in ph]
        if not canon:
            return {"error": "No English words found in the text."}
        lp = self.log_probs(wav)
        if lp.shape[0] < len(canon):
            return {"error": "The recording is too short for this sentence."}
        recognised = [pc.ID2PH[i] for i in pc.ctc_greedy(lp.argmax(-1), blank=0)]
        gate = speech_gate(canon, recognised, text)
        if gate:
            return gate
        rows = phone_features(lp, canon, wav=wav, norms=self.norms, formant_kw=self.formant_kw,
                              device=self.device)
        scores = self.score_rows(rows)

        phones, k = [], 0
        for wi, (w, ph) in enumerate(zip(words, word_phones)):
            for j in range(len(ph)):
                r = rows[k]
                score = round(float(scores[k]) * 50, 1)
                status = phone_status(r, score, ph, j, self.thresholds)
                phones.append({
                    "word": w, "word_index": wi, "expected": r["phone"], "heard": r["heard"],
                    "status": status, "ok": status != "error", "accent_variant": status == "variant",
                    "score": score,
                    "start": _num(r["start"]), "end": _num(r["end"]),
                    "tip": pc.feedback_for(r["phone"], r["heard"]) if status in ("error", "almost") else None,
                    "heard_respell": (heard_respell(ph, word_stress[wi], j, r["heard"])
                                      if status in ("error", "almost") else None),
                })
                k += 1
        trim_word_silence(phones, wav)
        vowels = []
        for r, ph in zip(rows, phones):
            if r["phone"] in pc.MONOPHTHONGS and np.isfinite(r["zF1"]):
                ref = (self.norms or {}).get("vowels", {}).get(r["phone"], {})
                vowels.append({"phone": r["phone"], "word": ph["word"], "F1": _num(r["F1"]), "F2": _num(r["F2"]),
                               "zF1": _num(r["zF1"]), "zF2": _num(r["zF2"]),
                               "ref_zF1": _num(ref.get("zF1")), "ref_zF2": _num(ref.get("zF2")),
                               "ok": ph["ok"]})
        stress_out = self._word_stress(wav, words, word_phones, word_stress, phones)
        word_of = [wi for wi, ph in enumerate(word_phones) for _ in ph]
        extras = find_insertions(canon, word_of, recognised)
        word_scores = []
        for wi, w in enumerate(words):
            ps = [p for p in phones if p["word_index"] == wi]
            extra = [{"phone": e["phone"]} for e in extras if e["word_index"] == wi]
            word_scores.append({"word": w, "score": round(float(np.mean([p["score"] for p in ps])), 1),
                                "ok": all(p["ok"] for p in ps) and not extra,
                                "respell": respell(word_phones[wi], word_stress[wi]),
                                "extra": extra, "stress": stress_out[wi]})
        tips = []
        for p in phones:
            if p["tip"] and p["tip"] not in tips:
                tips.append(p["tip"])
        count = {s: sum(p["status"] == s for p in phones) for s in ("correct", "variant", "almost", "error")}
        count["extra"] = len(extras)
        count["stress"] = sum(1 for s in stress_out if s and s["flagged"])
        return {"text": text, "overall": round(float(np.mean(scores)) * 50, 1),
                "summary": {"total": len(phones), **count},
                "words": word_scores, "phones": phones, "vowels": vowels, "tips": tips,
                "recognised": " ".join(recognised), "expected": " ".join(canon)}


    def _word_stress(self, wav, words, word_phones, word_stress, phones):
        """Per word: stress-check dict, or None when the word does not get a check.
        Never touches phone scores or the overall score."""
        cfg = self.coach_cfg["stress"]
        out, todo = [None] * len(words), []
        for wi in range(len(words)):
            syls = syllables(word_phones[wi], word_stress[wi])
            marks = [s["stress"] for s in syls]
            if not wants_stress_check(words[wi], len(syls), 1 in marks, len(words) == 1, cfg["min_syllables_in_sentence"]):
                continue
            ps = [p for p in phones if p["word_index"] == wi]
            spans = [(ps[s["vowel_index"]]["start"], ps[s["vowel_index"]]["end"]) for s in syls]
            if any(a is None or b is None or b <= a for a, b in spans):
                continue
            todo.append((wi, marks.index(1), spans))
        if todo:
            f0_t, f0 = ((np.array([]), np.array([])) if not cfg["w_pitch"]       # pYIN is slow: skip it when
                     else pc.pitch_track(wav, SR)[:2])                     # pitch is not used
            for wi, expected, spans in todo:
                prom = prominence(syllable_features(wav, spans, f0_t, f0, SR),
                                  cfg["w_dur"], cfg["w_energy"], cfg["w_pitch"])
                out[wi] = {**check_stress(expected, prom, cfg["margin"]),
                           "syllables": respell(word_phones[wi], word_stress[wi]).split("-"),
                           "prominence": [round(v, 3) for v in prom]}
        return out


def speech_gate(canon, recognised, text):
    """Return an error dict when the recording holds no speech or a different sentence, else None."""
    n = max(1, len(canon))
    if len(recognised) / n < MIN_HEARD_RATIO:
        return {"error": "We couldn't hear any speech. Check your microphone and read the sentence aloud.",
                "code": "no_speech"}
    matched = sum(1 for c, r in zip(canon, pc.realised_per_canonical(canon, recognised)) if c == r)
    if matched / n < MIN_MATCH_RATIO:
        return {"error": f'That didn\'t sound like "{text.strip().rstrip(".!?")}". Read the sentence shown and try again.',
                "code": "wrong_sentence"}
    return None


def trim_word_silence(phones, wav, floor_db=WORD_TRIM_FLOOR_DB):
    """Shrink each word's time span to the part that actually contains sound.

    CTC forced alignment gives every phone the blank frames that follow it, so the last phone of a
    word also "owns" the pause after the word. That made words look as if they were spoken over
    silence. Frames quieter than `floor_db` below the loudest frame are trimmed from word edges.
    """
    hop = int(SR * FRAME_S)
    n = len(wav) // hop
    if n == 0:
        return
    frames = np.asarray(wav[: n * hop], dtype=np.float64).reshape(n, hop)
    energy = 10 * np.log10(np.mean(frames ** 2, axis=1) + 1e-12)
    speech = energy > energy.max() + floor_db
    for wi in sorted({p["word_index"] for p in phones}):
        ps = [p for p in phones if p["word_index"] == wi and p["start"] is not None and p["end"] is not None]
        if not ps:
            continue
        a, b = int(round(ps[0]["start"] / FRAME_S)), int(round(ps[-1]["end"] / FRAME_S))
        idx = np.nonzero(speech[a:min(b, n)])[0]
        if len(idx) == 0:
            continue
        new_a, new_b = a + int(idx[0]), a + int(idx[-1]) + 1
        if new_a * FRAME_S < ps[0]["end"]:
            ps[0]["start"] = round(new_a * FRAME_S, 3)
        if new_b * FRAME_S > ps[-1]["start"]:
            ps[-1]["end"] = round(new_b * FRAME_S, 3)


def phone_status(row, score, word_phones, j, thresholds):
    """How to present one phone to the learner: correct | variant | almost | error.

    Rule B decides whether the recogniser's difference counts at all. On top of it:
    - a dropped /r/ before a consonant or at the end of a word is non-rhotic Indian English (variant);
    - a flagged phone is an "error" only if the expert-trained scorer agrees it is weak. Otherwise
      it is "almost". Deletions need a lower score, because the CTC recogniser often misses short
      sounds in clusters (e.g. /l/ in "sells") even for fluent speakers.
    """
    phone, heard = row["phone"], row["heard"]
    nxt = word_phones[j + 1] if j + 1 < len(word_phones) else None
    if phone == "ɹ" and heard == "-" and (nxt is None or nxt not in pc.VOWELS):
        return "variant"
    if not flag_indian(row, thresholds):
        return "variant" if heard != phone and (phone, heard) in pc.INDIAN_ENGLISH_ACCEPT else "correct"
    limit = ERROR_SCORE_DELETION if heard == "-" else ERROR_SCORE_SUBSTITUTION
    return "error" if score < limit else "almost"


# Letter names for acronyms such as "AI" or "USA" (the dictionary would read them as words).
_LETTER_ARPA = {
    "A": "EY", "B": "B IY", "C": "S IY", "D": "D IY", "E": "IY", "F": "EH F", "G": "JH IY", "H": "EY CH",
    "I": "AY", "J": "JH EY", "K": "K EY", "L": "EH L", "M": "EH M", "N": "EH N", "O": "OW", "P": "P IY",
    "Q": "K Y UW", "R": "AA R", "S": "EH S", "T": "T IY", "U": "Y UW", "V": "V IY",
    "W": "D AH B AH L Y UW", "X": "EH K S", "Y": "W AY", "Z": "Z IY",
}


def split_words(text):
    """Words of a text: runs of letters and apostrophes that contain at least one letter
    (a lone apostrophe or a number is not a word)."""
    return re.findall(r"[A-Za-z']*[A-Za-z][A-Za-z']*", text)


def is_acronym(word):
    return len(word) > 1 and word.isalpha() and word.isupper()


def word_to_phones_stress(word):
    """(canonical phones, stress per phone) for one word; all-capital words of 2+ letters are
    spelled out letter by letter, stressed on the last letter as in natural speech (jee-pee-YOO)."""
    if is_acronym(word):
        phones, _ = pc.arpabet_to_phones_stress(" ".join(_LETTER_ARPA[c] for c in word).split())
        vowels = [i for i, p in enumerate(phones) if p in pc.VOWELS]
        last_letter_vowel = max(i for i in vowels if i >= len(phones) - len(_LETTER_ARPA[word[-1]].split()))
        return phones, [None if p not in pc.VOWELS else 1 if i == last_letter_vowel else 2
                        for i, p in enumerate(phones)]
    return pc.text_to_phones_stress(word)


def wants_stress_check(word, n_syllables, has_primary, single_word, min_syllables_in_sentence):
    """Stress check for this word? Not for acronyms (letter names are stressed evenly enough
    that the check would only guess), otherwise as stress_applies decides."""
    if is_acronym(word):
        return False
    return stress_applies(n_syllables, has_primary, single_word, min_syllables_in_sentence)


def word_to_phones(word):
    """Canonical phones for one word; all-capital words of 2+ letters are spelled out."""
    return word_to_phones_stress(word)[0]


def heard_respell(phones, stress, j, heard):
    """Respelling of a word with phone j replaced by what was heard ('-' = left out)."""
    phones, stress = list(phones), list(stress)
    if heard == "-":
        del phones[j], stress[j]
    else:
        phones[j] = heard
        if heard in pc.VOWELS and stress[j] is None:
            stress[j] = 0
        elif heard not in pc.VOWELS:
            stress[j] = None
    return respell(phones, stress)


def pronunciation(text):
    """Canonical phones per word, for showing the expected pronunciation before recording."""
    out = []
    for w in split_words(text):
        phones, stress = word_to_phones_stress(w)
        out.append({"word": w, "phones": phones, "stress": stress, "respell": respell(phones, stress)})
    return out


_tts_cache = {}


async def synthesize(text, voice="female", rate="normal"):
    """MP3 bytes of `text` read by an Indian-English neural voice (cached in memory)."""
    import edge_tts
    key = (text, voice, rate)
    if key not in _tts_cache:
        audio = bytearray()
        async for chunk in edge_tts.Communicate(text, TTS_VOICES[voice], rate=TTS_RATES[rate]).stream():
            if chunk["type"] == "audio":
                audio += chunk["data"]
        if not audio:
            raise RuntimeError("The voice service returned no audio.")
        if len(_tts_cache) >= TTS_CACHE_MAX:
            _tts_cache.pop(next(iter(_tts_cache)))
        _tts_cache[key] = bytes(audio)
    return _tts_cache[key]


def _num(v):
    try:
        v = float(v)
    except (TypeError, ValueError):
        return None
    return round(v, 3) if np.isfinite(v) else None


# =============================================================================
# Audio decoding (browser uploads are often WebM/Opus)
# =============================================================================
def decode_audio(data, filename="audio"):
    import soundfile as sf
    import io
    try:
        wav, sr = sf.read(io.BytesIO(data), dtype="float32")
    except Exception:
        suffix = os.path.splitext(filename)[1] or ".webm"
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as f:
            f.write(data); path = f.name
        try:
            out = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", path, "-ac", "1", "-ar", str(SR),
                                  "-f", "wav", "pipe:1"], capture_output=True, check=True).stdout
        finally:
            os.unlink(path)
        wav, sr = sf.read(io.BytesIO(out), dtype="float32")
    if wav.ndim > 1:
        wav = wav.mean(axis=1)
    if sr != SR:
        import librosa
        wav = librosa.resample(wav, orig_sr=sr, target_sr=SR)
    return wav


# =============================================================================
# Visuals
# =============================================================================
def render_html(res):
    if "error" in res:
        return f"<div style='color:#d1495b;font-weight:600'>{res['error']}</div>"
    css = ("<style>.pl-w{display:inline-block;margin:6px 10px 6px 0;text-align:center;vertical-align:top}"
           ".pl-word{font-size:20px;font-weight:600;padding:2px 6px;border-radius:6px}"
           ".pl-ph{font-family:monospace;font-size:14px;margin-top:4px}"
           ".pl-ph span{padding:1px 3px;border-radius:4px;margin:0 1px}"
           ".ok{background:#e6f6ef;color:#0b6e4f}.bad{background:#fde8ea;color:#b3243a}"
           ".acc{background:#fff4dc;color:#8a5a00}</style>")
    score = res["overall"]
    color = "#0b6e4f" if score >= 80 else "#8a5a00" if score >= 60 else "#b3243a"
    html = [css, f"<div style='font-size:28px;font-weight:700;color:{color}'>Score: {score:.0f}/100</div>"]
    html.append("<div style='margin:8px 0;font-size:13px;color:#666'>"
                "<span class='ok' style='padding:1px 6px;border-radius:4px'>correct</span> "
                "<span class='acc' style='padding:1px 6px;border-radius:4px'>Indian-English variant (accepted)</span> "
                "<span class='bad' style='padding:1px 6px;border-radius:4px'>needs work</span></div><div>")
    for wi, w in enumerate(res["words"]):
        ps = [p for p in res["phones"] if p["word_index"] == wi]
        cls = "ok" if w["ok"] else "bad"
        spans = []
        for p in ps:
            c = "bad" if not p["ok"] else "acc" if p["accent_variant"] else "ok"
            label = p["expected"] if p["ok"] and not p["accent_variant"] else f"{p['expected']}→{p['heard']}"
            spans.append(f"<span class='{c}' title='score {p['score']:.0f}'>{label}</span>")
        html.append(f"<div class='pl-w'><div class='pl-word {cls}'>{w['word']}</div>"
                    f"<div class='pl-ph'>{''.join(spans)}</div></div>")
    html.append("</div>")
    if res["tips"]:
        html.append("<h4 style='margin-top:14px'>How to improve</h4><ul>")
        html += [f"<li>{t}</li>" for t in res["tips"]]
        html.append("</ul>")
    else:
        html.append("<p style='margin-top:12px'>🎉 No pronunciation problems detected.</p>")
    html.append(f"<details style='margin-top:10px;color:#555'><summary>Phone sequences</summary>"
                f"<div style='font-family:monospace'>expected: {res['expected']}<br>heard: {res['recognised']}</div></details>")
    return "".join(html)


def vowel_chart(res, norms=None):
    # Object-oriented Matplotlib (no pyplot): backend-independent and safe in server threads.
    from matplotlib.figure import Figure
    from matplotlib.patches import Ellipse
    fig = Figure(figsize=(5.5, 4.6))
    ax = fig.subplots()
    if norms:
        for v, n in norms.get("vowels", {}).items():
            ax.add_patch(Ellipse((n["zF2"], n["zF1"]), 2 * n["zF2_sd"], 2 * n["zF1_sd"],
                                 color="#8d99ae", alpha=0.18))
            ax.text(n["zF2"], n["zF1"], v, color="#5c677d", ha="center", va="center", fontsize=12)
    for t in (res or {}).get("vowels", []):
        c = "#0b6e4f" if t["ok"] else "#d1495b"
        ax.scatter(t["zF2"], t["zF1"], color=c, s=55, zorder=3, edgecolor="white")
        ax.annotate(f"{t['phone']} ({t['word']})", (t["zF2"], t["zF1"]), textcoords="offset points",
                    xytext=(5, 5), fontsize=8, color=c)
    ax.set_xlim(2.6, -2.6); ax.set_ylim(2.6, -2.6)
    ax.set_xlabel("F2 (z)  ←  front · back  →"); ax.set_ylabel("F1 (z)  ←  high · low  →")
    ax.set_title("Your vowels vs fluent Indian-English speakers (grey)", fontsize=10)
    ax.spines[["top", "right"]].set_visible(False)
    fig.tight_layout()
    return fig


# =============================================================================
# Gradio UI
# =============================================================================
def build_gradio(engine):
    import gradio as gr

    def run(prompt, custom, audio):
        text = (custom or "").strip() or prompt
        if audio is None:
            return "<b>Record or upload audio first.</b>", None, None
        sr, wav = audio
        wav = np.asarray(wav, dtype=np.float32)
        if np.issubdtype(np.asarray(audio[1]).dtype, np.integer):
            wav = wav / 32768.0
        if wav.ndim > 1:
            wav = wav.mean(axis=1)
        if sr != SR:
            import librosa
            wav = librosa.resample(wav, orig_sr=sr, target_sr=SR)
        res = engine.analyze(wav, text)
        if "error" in res:
            return render_html(res), None, res
        return render_html(res), vowel_chart(res, engine.norms), res

    with gr.Blocks() as demo:
        gr.Markdown("# 🗣️ PhonoLens\n**Pronunciation feedback for Indian English speakers.** "
                    "Pick a sentence (or type your own), record yourself reading it, and click *Analyse*.")
        with gr.Row():
            with gr.Column(scale=1):
                prompt = gr.Dropdown(PROMPTS, value=PROMPTS[0], label="Practice sentence")
                custom = gr.Textbox(label="…or type your own sentence", placeholder="optional")
                audio = gr.Audio(sources=["microphone", "upload"], type="numpy", label="Your recording")
                btn = gr.Button("Analyse", variant="primary")
            with gr.Column(scale=2):
                out_html = gr.HTML()
                out_plot = gr.Plot(label="Vowel chart")
        with gr.Accordion("Raw JSON (same as the API response)", open=False):
            out_json = gr.JSON()
        btn.click(run, [prompt, custom, audio], [out_html, out_plot, out_json])
    return demo


# =============================================================================
# FastAPI backend (backup / for a React frontend later)
# =============================================================================
FEEDBACK_PATH = os.environ.get("PHONOLENS_FEEDBACK",
                               os.path.join(os.path.dirname(os.path.abspath(__file__)), "feedback", "disputes.jsonl"))


def speak_analysis(engine, transcriber, wav, prompt, cfg, question=""):
    """The /speak report: Whisper words -> delivery metrics, plus pronunciation clarity from
    Engine.analyze on each transcript segment (fillers left out of its text)."""
    from fastapi import HTTPException
    words, segments = transcriber(wav)
    if speak.is_question_echo(speak.label_words(words), question):
        raise HTTPException(422, "It sounds like you read the question aloud. Now answer it in your own words: "
                                 "speak for 30 seconds to 2 minutes.")
    rep = speak.delivery_report(words, pc.pitch_track(wav, SR, hop_ms=20.0)[1], cfg)
    if rep["words"] < cfg["min_words"]:
        raise HTTPException(422, "We couldn't hear enough of an answer. Speak for at least a few sentences.")
    results = []
    for seg in segments:
        seg_words = [w for w in rep["transcript"]
                     if w["kind"] != "filler" and seg["start"] - 0.05 <= w["start"] <= seg["end"] + 0.05]
        text = " ".join(w["word"] for w in seg_words)
        if not split_words(text):
            continue
        a, b = max(0, int((seg["start"] - 0.15) * SR)), min(len(wav), int((seg["end"] + 0.15) * SR))
        try:
            res = engine.analyze(wav[a:b], text)
        except Exception:
            continue
        if "error" not in res:
            results.append(res)
    unclear = speak.least_clear(results, cfg["clarity_words"], cfg["clarity_min_letters"])
    rep["metrics"]["clarity"] = {
        "words": unclear, "verdict": "good" if not unclear else "ok" if len(unclear) <= 2 else "work",
        "label": "Every word came through clearly." if not unclear else "A few words were less clear.",
        "tip": "Nice, clear speech." if not unclear else "Practise these words slowly, then use them in a sentence."}
    rep["prompt"] = prompt
    rep["caveat"] = "The transcript is machine-made and may tidy up some mistakes."
    return rep


def build_api(engine, feedback_path=None, transcriber=None):
    import threading
    import time
    from typing import Literal, Optional
    from fastapi import FastAPI, File, Form, HTTPException, Query, Response, UploadFile
    from fastapi.middleware.cors import CORSMiddleware
    from pydantic import BaseModel, Field

    app = FastAPI(title="PhonoLens API", version="1.0")
    app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
    feedback_path = feedback_path or FEEDBACK_PATH
    feedback_lock = threading.Lock()
    transcriber = transcriber or speak.Transcriber()

    class Dispute(BaseModel):
        """A learner's "this seems wrong" report. Only the verdict is kept, never audio."""
        text: str = Field(..., min_length=1, max_length=300)
        word: str = Field(..., min_length=1, max_length=60)
        expected: str = Field("", max_length=12)
        heard: str = Field("", max_length=12)
        score: Optional[float] = Field(None, ge=0, le=100)
        status: Literal["error", "almost", "variant", "correct", "stress", "extra"]
        comment: str = Field("", max_length=500)

    @app.post("/feedback")
    def feedback(d: Dispute):
        """Append one disputed verdict as a JSON line (opt-in from the web app)."""
        row = {"t": time.strftime("%Y-%m-%dT%H:%M:%S"), **d.model_dump()}
        with feedback_lock:
            os.makedirs(os.path.dirname(feedback_path), exist_ok=True)
            with open(feedback_path, "a", encoding="utf-8") as f:
                f.write(json.dumps(row, ensure_ascii=False) + "\n")
        return {"saved": True}

    @app.get("/health")
    def health():
        return {"status": "ok", "device": engine.device, "scorer": engine.scorer is not None,
                "norms": engine.norms is not None,
                "whisper": "loaded" if transcriber.loaded else "not_loaded"}

    @app.get("/prompts")
    def prompts():
        return {"prompts": PROMPTS}

    @app.get("/norms")
    def norms():
        """Indian-English vowel targets (Lobanov z-scores + SD) for drawing the vowel chart."""
        return {"vowels": (engine.norms or {}).get("vowels", {})}

    @app.get("/pronounce")
    def pronounce(text: str = Query(..., min_length=1, max_length=300)):
        """Expected (canonical) phones for each word of the sentence."""
        return {"text": text, "words": pronunciation(text)}

    @app.get("/tts")
    async def tts(text: str = Query(..., min_length=1, max_length=300),
                  voice: Literal["female", "male"] = "female",
                  rate: Literal["normal", "slow"] = "normal"):
        """The sentence read correctly by a fluent Indian-English voice (audio/mpeg)."""
        try:
            audio = await synthesize(text.strip(), voice, rate)
        except Exception as e:
            raise HTTPException(503, f"The reference voice is unavailable right now ({type(e).__name__}).")
        return Response(audio, media_type="audio/mpeg", headers={"Cache-Control": "public, max-age=86400"})

    @app.post("/analyze")
    def analyze(audio: UploadFile = File(...), text: str = Form(...), alts: Optional[str] = Form(None)):
        # Plain `def`: FastAPI runs it in its thread pool, so analysis doesn't block the server.
        alternatives = None
        if alts:
            try:
                alternatives = json.loads(alts)
            except ValueError:
                raise HTTPException(400, "alts must be a JSON list of ARPAbet strings.")
            if not (isinstance(alternatives, list) and all(isinstance(a, str) for a in alternatives)):
                raise HTTPException(400, "alts must be a JSON list of ARPAbet strings.")
        data = audio.file.read()
        try:
            wav = decode_audio(data, audio.filename or "audio")
        except Exception as e:
            raise HTTPException(400, f"Could not decode audio: {e}")
        res = engine.analyze(wav, text, alternatives=alternatives)
        if "error" in res:
            raise HTTPException(422, res["error"])
        return res

    reading_cfg = load_json_config(READING_CONFIG)

    @app.post("/reading")
    def reading(audio: UploadFile = File(...), text: str = Form(..., max_length=3000),
                level: str = Form("")):
        """Reading fluency report for a passage read aloud (words correct per minute, etc.)."""
        rows = [(w, word_to_phones(w), e) for w, e in zip(split_words(text), sentence_ends(text))]
        rows = [r for r in rows if r[1]]
        pairs = [(w, ph) for w, ph, _ in rows]
        if not pairs:
            raise HTTPException(422, "The passage has no English words.")
        if len(pairs) > 400:
            raise HTTPException(422, "The passage is too long. Use up to 400 words.")
        try:
            wav = decode_audio(audio.file.read(), audio.filename or "audio")
        except Exception as e:
            raise HTTPException(400, f"Could not decode audio: {e}")
        if len(wav) > reading_cfg.get("max_seconds", 150) * SR * 1.1:
            raise HTTPException(422, "The recording is too long. Read for up to two and a half minutes.")
        res = analyze_reading(engine.log_probs, wav, SR, [w for w, _ in pairs], [ph for _, ph in pairs], reading_cfg,
                              ends=[e for _, _, e in rows])
        if "error" in res:
            raise HTTPException(422, res["error"])
        res["level"] = level
        res["band"] = band_for(res["summary"]["wcpm"], level, reading_cfg.get("bands", {}))
        return res

    speak_cfg = speak.load_config()

    @app.post("/speak")
    def speak_report(audio: UploadFile = File(...), prompt: str = Form("", max_length=60),
                     question: str = Form("", max_length=300)):
        """Interview / presentation delivery report on free speech (pace, pauses, fillers,
        voice variety, least clear words). Audio is transcribed locally and not kept."""
        try:
            wav = decode_audio(audio.file.read(), audio.filename or "audio")
        except Exception as e:
            raise HTTPException(400, f"Could not decode audio: {e}")
        if len(wav) > speak_cfg["max_seconds"] * SR * 1.1:
            raise HTTPException(422, "The answer is too long. Answer in up to two minutes.")
        if len(wav) < SR or np.abs(wav).max() < 1e-4:
            raise HTTPException(422, "We couldn't hear an answer. Check your microphone and try again.")
        return speak_analysis(engine, transcriber, wav, prompt, speak_cfg, question)

    return app