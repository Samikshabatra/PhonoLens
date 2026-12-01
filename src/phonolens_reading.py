"""Reading fluency: words correct per minute, skipped / misread words and hesitations.

The passage text is known, so no speech-to-text is needed: the recogniser's phones are lined up
with the passage's expected phones and each word is judged leniently as a whole (younger voices
make single sounds less reliable). Long recordings are recognised in chunks cut at pauses.
"""
import re

import numpy as np

import phonolens_core as pc

FRAME_S = 0.02            # wav2vec2: one output frame per 20 ms


def greedy_with_times(lp, offset_s=0.0, blank=0):
    """[(phone_id, time_s)] from a CTC posteriorgram: argmax per frame, repeats collapsed,
    blanks dropped; time is the first frame of each emitted phone (+ offset_s)."""
    ids = np.asarray(lp).argmax(-1)
    out, prev = [], None
    for t, i in enumerate(ids):
        i = int(i)
        if i != blank and i != prev:
            out.append((i, offset_s + t * FRAME_S))
        prev = i
    return out


def chunk_bounds(wav, sr, max_s=20.0, min_s=5.0, floor_db=-35.0):
    """Sample ranges covering wav, each at most max_s long, cut in the middle of the longest
    quiet stretch available (else exactly at max_s)."""
    n = len(wav)
    hop = int(sr * FRAME_S)
    frames = max(1, n // hop)
    x = np.asarray(wav[: frames * hop], dtype=np.float64).reshape(frames, hop)
    db = 10 * np.log10(np.mean(x ** 2, axis=1) + 1e-12)
    quiet = db < db.max() + floor_db
    bounds, start = [], 0
    max_len = int(max_s * sr)
    while n - start > max_len:
        lo, hi = (start + int(min_s * sr)) // hop, (start + max_len) // hop
        best, best_len, run_start = None, 0, None
        for f in range(lo, min(hi, frames)):
            if quiet[f]:
                run_start = f if run_start is None else run_start
                if f - run_start + 1 > best_len:
                    best_len, best = f - run_start + 1, (run_start, f)
            else:
                run_start = None
        cut = ((best[0] + best[1] + 1) // 2) * hop if best else start + max_len
        cut = min(cut, start + max_len)
        bounds.append((start, cut))
        start = cut
    bounds.append((start, n))
    return bounds


def align_left(ref, hyp):
    """Levenshtein alignment like phonolens_core.align, but ties go to the earliest match.
    A reader who stops early has their phones matched to the start of the passage, not to
    look-alike sounds near its end."""
    return [(r, h) for r, h in reversed(pc.align(ref[::-1], hyp[::-1]))]


def classify_words(word_phones, heard, leniency=0.5):
    """Status per word from what was heard for each expected phone ('-' = not heard):
    correct (at least `leniency` of its phones heard exactly), misread, skipped (nothing heard),
    not_reached (after the last word read correctly)."""
    rows, k = [], 0
    for ph in word_phones:
        h = heard[k:k + len(ph)]
        k += len(ph)
        n = max(1, len(ph))
        exact = sum(1 for a, b in zip(ph, h) if a == b)
        rows.append({"exact": exact, "n": len(ph), "heard": sum(1 for b in h if b != "-"),
                     "ok": exact / n >= leniency})
    last = max((i for i, r in enumerate(rows) if r["ok"]), default=-1)
    for i, r in enumerate(rows):
        r["status"] = ("not_reached" if i > last else "correct" if r["ok"]
                       else "skipped" if r["heard"] == 0 else "misread")
    return rows


WORD_RE = re.compile(r"[A-Za-z']*[A-Za-z][A-Za-z']*")     # same rule as phonolens_app.split_words


def sentence_ends(text):
    """For each word of text (app word rule): does a sentence end (. ! ?) right after it?"""
    ms = list(WORD_RE.finditer(text))
    return [bool(re.search(r"[.!?]", text[m.end(): ms[i + 1].start() if i + 1 < len(ms) else len(text)]))
            for i, m in enumerate(ms)]


def summarize_reading(words, hesitation_s=0.8, long_pause_s=2.0):
    """WCPM, accuracy and pauses from words [{status, start, end, sentence_end?}] (times may be
    None). Hesitations count only inside sentences; long pauses count anywhere."""
    reached = sum(1 for w in words if w["status"] != "not_reached")
    correct = sum(1 for w in words if w["status"] == "correct")
    timed = [(i, w) for i, w in enumerate(words)
             if w["status"] in ("correct", "misread") and w["start"] is not None and w["end"] is not None]
    wcpm = 0
    if timed:
        span = timed[-1][1]["end"] - timed[0][1]["start"]
        wcpm = round(correct / (span / 60)) if span > 0 else 0
    hes, longp = [], []
    for (i, a), (j, b) in zip(timed, timed[1:]):
        gap = round(b["start"] - a["end"], 1)
        at_full_stop = any(words[k].get("sentence_end") for k in range(i, j))
        if gap >= long_pause_s:
            longp.append({"after": i, "seconds": gap})
        elif gap >= hesitation_s and not at_full_stop:   # a breath at a full stop is not a hesitation
            hes.append({"after": i, "seconds": gap})
    return {"words": len(words), "reached": reached, "correct": correct,
            "accuracy": round(100 * correct / reached) if reached else 0,
            "wcpm": wcpm, "hesitations": hes, "long_pauses": longp,
            "reading_seconds": round(timed[-1][1]["end"] - timed[0][1]["start"], 1) if timed else 0.0}


def band_for(wcpm, level, bands):
    """on_track / building / needs_support from [low, high] WCPM bands per level (approximate)."""
    if level not in bands:
        return None
    low, high = bands[level]
    return "on_track" if wcpm >= high else "building" if wcpm >= low else "needs_support"


def analyze_reading(log_probs, wav, sr, words, word_phones, cfg, ends=None):
    """Full reading report. log_probs(wav_chunk) -> (T, C) CTC log-probs."""
    wav = np.asarray(wav, dtype=np.float32)
    if np.abs(wav).max() > 0:
        wav = wav / np.abs(wav).max() * 0.9
    rec = []
    for s, e in chunk_bounds(wav, sr, cfg.get("chunk_s", 20.0)):
        rec += greedy_with_times(log_probs(wav[s:e]), s / sr)
    if len(rec) < 5:
        return {"error": "We couldn't hear any reading. Check your microphone and read the passage aloud.",
                "code": "no_speech"}
    rec_ph = [pc.ID2PH[i] for i, _ in rec]
    canon = [p for ph in word_phones for p in ph]
    heard, times, ri = [], [], 0
    for c, h in align_left(canon, rec_ph):
        if c is None:
            ri += 1
            continue
        if h is None:
            heard.append("-"); times.append(None)
        else:
            heard.append(h); times.append(rec[ri][1]); ri += 1
    rows = classify_words(word_phones, heard, cfg.get("leniency", 0.5))
    out_words, k = [], 0
    ends = ends or [False] * len(words)
    for w, ph, r, end in zip(words, word_phones, rows, ends):
        ts = [t for t in times[k:k + len(ph)] if t is not None]
        k += len(ph)
        out_words.append({"word": w, "status": r["status"],
                          "start": round(min(ts), 2) if ts else None,
                          "end": round(max(ts) + 0.12, 2) if ts else None, "sentence_end": end})
    summary = summarize_reading(out_words, cfg.get("hesitation_s", 0.8), cfg.get("long_pause_s", 2.0))
    return {"words": out_words, "summary": summary}
