"""Interview Coach: delivery feedback on free speech (pace, pauses, fillers, voice variety, clarity).

Free speech has no known text, so a local Whisper model (faster-whisper "small") writes the
transcript with word times. Everything else here is a pure function of those word times and a
pitch track, so it is testable without any model.
"""
import json
import os
import re
import threading

import numpy as np

CONFIG_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "config", "speak.json")

DEFAULT_CONFIG = {
    "max_seconds": 120, "min_words": 5, "pause_s": 0.6, "long_pause_s": 2.0,
    "pace_wpm": {"good": [120, 160], "ok": [100, 180]},
    "long_pauses_per_min": {"good": [0, 1], "ok": [0, 3]},
    "fillers_per_min": {"good": [0, 3], "ok": [0, 6]},
    "variety_semitones": {"good": [2.5, 99], "ok": [1.5, 99]},
    "clarity_words": 5, "clarity_min_letters": 3,
}

FILLERS = {"um", "umm", "uh", "uhh", "uhm", "er", "erm", "hmm", "hm", "ah", "eh", "mm"}
# Short everyday words are not worth practising on their own, even when unclear.
FUNCTION_WORDS = {"the", "and", "but", "for", "are", "was", "were", "has", "had", "have", "you", "your",
                  "our", "its", "his", "her", "she", "him", "they", "them", "this", "that", "with",
                  "from", "into", "not", "can", "will", "would", "could", "should", "been", "being",
                  "there", "their", "then", "than", "what", "when", "which", "who", "how", "also",
                  "i'm", "it's", "don't", "i've", "i'll", "we're", "they're", "that's"}
PHRASES = [("you", "know"), ("i", "mean"), ("basically",), ("actually",), ("like",)]

# Whisper tends to drop hesitations; a prompt that contains them makes it keep them.
WHISPER_PROMPT = "Umm, let me think, uh, so I, er, hmm, basically worked on, like, the project."


def load_config(path=CONFIG_PATH):
    cfg = dict(DEFAULT_CONFIG)
    try:
        with open(path, encoding="utf-8") as f:
            cfg.update({k: v for k, v in json.load(f).items() if not k.startswith("_")})
    except (OSError, ValueError):
        pass
    return cfg


def clean_word(w):
    """Lower-case word without surrounding punctuation ("" if nothing is left)."""
    return re.sub(r"^[^a-z0-9']+|[^a-z0-9']+$", "", str(w).strip().lower())


def label_words(words):
    """Copy of words [{word, start, end}] with kind = 'filler' (um, uh…), 'phrase' (overused:
    you know, I mean, basically, actually, like) or 'word'."""
    out = [dict(w, kind="word") for w in words]
    toks = [clean_word(w["word"]) for w in out]
    i = 0
    while i < len(out):
        if toks[i] in FILLERS:
            out[i]["kind"] = "filler"
            i += 1
            continue
        for ph in PHRASES:
            if tuple(toks[i:i + len(ph)]) == ph:
                for j in range(i, i + len(ph)):
                    out[j]["kind"] = "phrase"
                out[i]["phrase"] = " ".join(ph)
                i += len(ph)
                break
        else:
            i += 1
    return out


def find_pauses(words, pause_s=0.6, long_s=2.0):
    """Gaps between consecutive words of at least pause_s: [{after, seconds, long}]."""
    out = []
    for i, (a, b) in enumerate(zip(words, words[1:])):
        gap = round(float(b["start"]) - float(a["end"]), 1)
        if gap >= pause_s:
            out.append({"after": i, "seconds": gap, "long": gap >= long_s})
    return out


def speaking_seconds(words):
    return max(0.0, float(words[-1]["end"]) - float(words[0]["start"])) if words else 0.0


def pace_wpm(words):
    """Real words (not fillers) per minute, from the first word to the last."""
    secs = speaking_seconds(words)
    n = sum(1 for w in words if w.get("kind", "word") != "filler" and clean_word(w["word"]))
    return round(n / (secs / 60)) if secs > 0 else 0


def pitch_variety(f0, min_voiced=20):
    """Standard deviation of pitch in semitones over voiced frames (None if too few)."""
    f = np.asarray(f0, dtype=np.float64)
    f = f[np.isfinite(f) & (f > 0)]
    if len(f) < min_voiced:
        return None
    st = 12 * np.log2(f / np.median(f))
    return round(float(np.std(st)), 2)


def rate(value, bands):
    """good / ok / work from {"good": [lo, hi], "ok": [lo, hi]} (inclusive)."""
    for name in ("good", "ok"):
        lo, hi = bands[name]
        if lo <= value <= hi:
            return name
    return "work"


def _pace_text(v, verdict, bands):
    lo, hi = bands["good"]
    if verdict == "good":
        return f"Comfortable pace ({lo}–{hi} is easy to follow).", "Keep this pace in the real interview."
    if v < lo:
        return "A little slow.", "Plan your first sentence before you start, then let the words flow."
    return "A little fast.", "Pause briefly at each full stop. It gives the listener time and makes you sound calm."


def delivery_report(words, f0, cfg):
    """Delivery metrics with a plain verdict and one tip each, plus the labelled transcript."""
    lab = label_words(words)
    secs = speaking_seconds(lab)
    mins = secs / 60 if secs > 0 else 0
    pauses = find_pauses(lab, cfg["pause_s"], cfg["long_pause_s"])
    n_long = sum(p["long"] for p in pauses)

    wpm = pace_wpm(lab)
    v = rate(wpm, cfg["pace_wpm"]) if lab else "work"
    label, tip = _pace_text(wpm, v, cfg["pace_wpm"])
    pace = {"value": wpm, "unit": "words per minute", "verdict": v, "label": label, "tip": tip}

    long_rate = n_long / mins if mins else 0
    v = rate(long_rate, cfg["long_pauses_per_min"])
    pause = {"count": len(pauses), "long": n_long, "verdict": v,
             "label": ("Smooth, with natural pauses." if v == "good"
                       else f"{n_long} long pause{'s' if n_long != 1 else ''} (over {cfg['long_pause_s']:g} s)."),
             "tip": ("Short pauses between ideas are good; keep them." if v == "good"
                     else "Long silences can sound unsure. Prepare 3 key points so you always know what comes next.")}

    breakdown = {}
    for w in lab:
        if w["kind"] == "filler":
            k = clean_word(w["word"])
            breakdown[k] = breakdown.get(k, 0) + 1
        elif w.get("phrase"):
            breakdown[w["phrase"]] = breakdown.get(w["phrase"], 0) + 1
    n_fill = sum(breakdown.values())
    per_min = round(n_fill / mins, 1) if mins else 0.0
    v = rate(per_min, cfg["fillers_per_min"])
    top = sorted(breakdown.items(), key=lambda kv: -kv[1])[:3]
    fillers = {"count": n_fill, "per_min": per_min, "breakdown": breakdown, "verdict": v,
               "label": ("Hardly any filler words." if v == "good" else
                         "Filler words: " + ", ".join(f"“{k}” ×{n}" for k, n in top) + "."),
               "tip": ("Nice and clean." if v == "good" else
                       "When you feel an “um” coming, close your lips and pause instead. A silent pause sounds confident.")}

    st = pitch_variety(f0)
    if st is None:
        variety = {"value": None, "unit": "semitones", "verdict": "unknown",
                   "label": "Not enough voiced speech to judge.", "tip": "Speak a little louder and closer to the microphone."}
    else:
        v = rate(st, cfg["variety_semitones"])
        variety = {"value": st, "unit": "semitones", "verdict": v,
                   "label": {"good": "Lively, varied voice.", "ok": "Some variety in your voice.",
                             "work": "Your voice sounds quite flat."}[v],
                   "tip": ("Keep it up: variety keeps listeners interested." if v == "good" else
                           "Lift your voice on the key word of each sentence, and let it fall at the end.")}

    return {"transcript": lab, "pauses": pauses, "speaking_seconds": round(secs, 1),
            "words": sum(1 for w in lab if w["kind"] != "filler"),
            "metrics": {"pace": pace, "pauses": pause, "fillers": fillers, "variety": variety}}


def is_question_echo(labelled, question, max_extra=2):
    """True when the speaker only read the question back: (almost) every real word they said is
    a word of the question, and they said most of it. A real answer adds many words of its own."""
    q = {clean_word(w) for w in str(question or "").split()} - {""}
    said = [clean_word(w["word"]) for w in labelled if w.get("kind") != "filler" and clean_word(w["word"])]
    if not q or not said:
        return False
    extra = sum(1 for w in said if w not in q)
    covered = len(q & set(said)) / len(q)
    return extra <= max_extra and covered >= 0.6


def least_clear(results, n=5, min_letters=3):
    """The n lowest-scoring distinct words (not ok, at least min_letters letters) from several
    Engine.analyze results, each with its main issue (the worst phone's heard respelling and tip)."""
    best = {}
    for res in results:
        for wi, w in enumerate(res.get("words", [])):
            key = clean_word(w["word"])
            if (w.get("ok", True) or key in FUNCTION_WORDS or key in FILLERS
                    or sum(c.isalpha() for c in key) < min_letters):
                continue
            bad = [p for p in res.get("phones", []) if p.get("word_index") == wi and p.get("status") in ("error", "almost")]
            worst = min(bad, key=lambda p: p["score"]) if bad else None
            item = {"word": key, "score": w["score"], "respell": w.get("respell"),
                    "heard_respell": worst and worst.get("heard_respell"), "tip": worst and worst.get("tip")}
            if key not in best or item["score"] < best[key]["score"]:
                best[key] = item
    return sorted(best.values(), key=lambda x: x["score"])[:n]


class Transcriber:
    """faster-whisper "small", loaded on first use (keeps server startup fast)."""

    def __init__(self, model="small", device=None):
        self.model_name, self.device, self.model = model, device, None
        self.lock = threading.Lock()

    @property
    def loaded(self):
        return self.model is not None

    def _load(self):
        from faster_whisper import WhisperModel
        dev = self.device
        if dev is None:
            import ctranslate2
            dev = "cuda" if ctranslate2.get_cuda_device_count() > 0 else "cpu"
        try:
            self.model = WhisperModel(self.model_name, device=dev, compute_type="float16" if dev == "cuda" else "int8")
        except Exception:
            if dev == "cpu":
                raise
            self.model = WhisperModel(self.model_name, device="cpu", compute_type="int8")

    def __call__(self, wav):
        """[{word, start, end}] and the segments [{start, end, text}] for 16 kHz float audio."""
        with self.lock:
            if self.model is None:
                self._load()
            segs, _ = self.model.transcribe(np.asarray(wav, dtype=np.float32), language="en",
                                            word_timestamps=True, initial_prompt=WHISPER_PROMPT,
                                            condition_on_previous_text=False, vad_filter=False)
            segs = list(segs)
        words = [{"word": w.word.strip(), "start": round(float(w.start), 2), "end": round(float(w.end), 2)}
                 for s in segs for w in (s.words or []) if w.word.strip()]
        return words, [{"start": float(s.start), "end": float(s.end), "text": s.text.strip()} for s in segs]
