"""Tune the Reading page's leniency on real recordings.

Each recording in DIR is a pair:
    <name>.wav    the student reading aloud
    <name>.json   {"text": "<the passage>", "wrong": [indexes of words the teacher marked
                   misread or skipped, 0-based, counting words as the app does]}

For every leniency value it prints word-level agreement with the teacher (over the words the
student reached) and how many correct words the app called wrong / wrong words it called correct.

    .venv\\Scripts\\python.exe scripts/tune_reading.py DIR --leniency 0.3 0.4 0.5 0.6 0.7

Without DIR it uses the built-in passages read by the en-IN reference voices (cached in
tests/fixtures/audio/tune/), where every word counts as correct; that only measures false alarms.
Put the chosen value in src/config/reading.json ("leniency").
"""
import argparse
import asyncio
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "src"))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
sys.path.insert(0, os.path.join(ROOT, "tests", "fixtures"))


def load_dir(folder):
    import soundfile as sf
    items = []
    for fn in sorted(os.listdir(folder)):
        if not fn.lower().endswith(".wav"):
            continue
        meta_path = os.path.join(folder, os.path.splitext(fn)[0] + ".json")
        if not os.path.exists(meta_path):
            print("skipped (no .json next to it):", fn)
            continue
        with open(meta_path, encoding="utf-8") as f:
            meta = json.load(f)
        x, sr = sf.read(os.path.join(folder, fn), dtype="float32")
        if x.ndim > 1:
            x = x.mean(axis=1)
        if sr != 16000:
            import librosa
            x = librosa.resample(x, orig_sr=sr, target_sr=16000)
        items.append((fn, x, meta["text"], set(meta.get("wrong", []))))
    return items


async def load_tts():
    from tune_stress import RATES, VOICES, cached_audio
    with open(os.path.join(ROOT, "src", "web", "data", "passages.json"), encoding="utf-8") as f:
        passages = json.load(f)["passages"]
    return [(f"{p['id']} {v} {r}", await cached_audio(p["text"], v, r), p["text"], set())
            for p in passages for v in VOICES for r in RATES]


def score(items, eng, leniency):
    from phonolens_app import READING_CONFIG, load_json_config, split_words, word_to_phones
    from phonolens_reading import analyze_reading
    cfg = {**load_json_config(READING_CONFIG), "leniency": leniency}
    agree = total = false_alarm = missed = 0
    for name, x, text, wrong in items:
        pairs = [(w, ph) for w in split_words(text) if (ph := word_to_phones(w))]
        res = analyze_reading(eng.cached_log_probs, x, 16000, [w for w, _ in pairs], [p for _, p in pairs], cfg)
        if "error" in res:
            print("  error:", name, res["error"])
            continue
        for i, w in enumerate(res["words"]):
            if w["status"] == "not_reached":
                continue
            app_wrong, teacher_wrong = w["status"] != "correct", i in wrong
            total += 1
            agree += app_wrong == teacher_wrong
            false_alarm += app_wrong and not teacher_wrong
            missed += teacher_wrong and not app_wrong
    return agree, total, false_alarm, missed


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("dir", nargs="?", help="folder of <name>.wav + <name>.json recordings")
    ap.add_argument("--leniency", type=float, nargs="+", default=[0.3, 0.4, 0.5, 0.6, 0.7])
    args = ap.parse_args()

    from phonolens_app import Engine
    eng = Engine(os.path.join(ROOT, "src", "phonolens-ft"), os.path.join(ROOT, "src", "phonolens-app"))
    memo = {}

    def cached_log_probs(chunk):          # same chunks for every leniency: recognise once
        key = (len(chunk), float(chunk[:200].sum()), float(chunk[-200:].sum()))
        if key not in memo:
            memo[key] = eng.log_probs(chunk)
        return memo[key]
    eng.cached_log_probs = cached_log_probs

    items = load_dir(args.dir) if args.dir else await load_tts()
    print(f"{len(items)} recordings ({'teacher-marked' if args.dir else 'reference voices, all words correct'})")
    print("leniency  agreement  app-wrong-but-correct  app-correct-but-wrong  words")
    for le in args.leniency:
        a, t, fa, mi = score(items, eng, le)
        print(f"{le:8.2f}  {a / max(t, 1):9.3f}  {fa:21d}  {mi:21d}  {t:5d}")


if __name__ == "__main__":
    asyncio.run(main())
