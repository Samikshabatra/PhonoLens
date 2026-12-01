"""Tune the word-stress check's margin on correctly stressed reference speech.

Reads the practice sets in src/web/data/packs.json, has the en-IN reference voices (female, male;
normal, slow) read every word of the "words" packs and every sentence of the "sentences" packs
(audio cached in tests/fixtures/audio/tune/), analyses each recording once, and reports for each
margin how often a correctly stressed word would be flagged (false flags).

    .venv\\Scripts\\python.exe scripts/tune_stress.py --margins 0.4 0.6 0.8 1.0 1.2
    .venv\\Scripts\\python.exe scripts/tune_stress.py --wrong path/to/wrong_stress_wavs   # <word>.wav files

Wrong-stress recordings (spoken with the stress on the wrong part on purpose) give the hit rate.
"""
import argparse
import asyncio
import json
import os
import re
import sys

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "src"))
sys.path.insert(0, os.path.join(ROOT, "tests", "fixtures"))

CACHE = os.path.join(ROOT, "tests", "fixtures", "audio", "tune")
VOICES, RATES = ("female", "male"), ("normal", "slow")


def slug(text):
    return re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")[:60]


def load_items():
    with open(os.path.join(ROOT, "src", "web", "data", "packs.json"), encoding="utf-8") as f:
        packs = json.load(f)["packs"]
    words = [it for p in packs if p["kind"] == "words" for it in p["items"]]
    sentences = [it["text"] for p in packs if p["kind"] == "sentences" for it in p["items"]]
    return words, sentences


async def cached_audio(text, voice, rate):
    import soundfile as sf
    from make_fixtures import SR, tts_wav
    path = os.path.join(CACHE, f"{slug(text)}__{voice}_{rate}.wav")
    if not os.path.exists(path):
        os.makedirs(CACHE, exist_ok=True)
        sf.write(path, await tts_wav(text, voice, rate), SR)
    x, _ = sf.read(path, dtype="float32")
    return x


def stress_entries(res):
    """(word, expected, prominence) for every stress-checked word in an analysis result."""
    return [(w["word"], w["stress"]["expected"], w["stress"]["prominence"])
            for w in res.get("words", []) if w.get("stress")]


def flag_rate(entries, margin):
    from phonolens_wordchecks import check_stress
    if not entries:
        return float("nan")
    return float(np.mean([check_stress(e, p, margin)["flagged"] for _, e, p in entries]))


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--margins", type=float, nargs="+", default=[0.4, 0.6, 0.8, 1.0, 1.2])
    ap.add_argument("--wrong", help="folder of <word>.wav recordings with deliberately wrong stress")
    args = ap.parse_args()

    from phonolens_app import Engine
    eng = Engine(os.path.join(ROOT, "src", "phonolens-ft"), os.path.join(ROOT, "src", "phonolens-app"))
    words, sentences = load_items()

    single, in_sentence, rejected = [], [], []
    for voice in VOICES:
        for rate in RATES:
            for it in words:
                res = eng.analyze(await cached_audio(it["text"], voice, rate), it["text"], alternatives=it.get("alts"))
                if "error" in res: rejected.append((it["text"], voice, rate, res["error"]))
                single += stress_entries(res)
            for s in sentences:
                res = eng.analyze(await cached_audio(s, voice, rate), s)
                if "error" in res: rejected.append((s, voice, rate, res["error"]))
                in_sentence += stress_entries(res)
    for r in rejected:
        print("rejected by the speech check (correct reference speech):", *r)
    print(f"correct-stress words checked: {len(single)} single words, {len(in_sentence)} inside sentences")
    print("margin  false-flag(single)  false-flag(sentence)  false-flag(all)")
    for m in args.margins:
        print(f"{m:6.2f}  {flag_rate(single, m):18.3f}  {flag_rate(in_sentence, m):20.3f}  "
              f"{flag_rate(single + in_sentence, m):15.3f}")

    if args.wrong:
        import soundfile as sf
        wrong = []
        for fn in sorted(os.listdir(args.wrong)):
            if fn.lower().endswith(".wav"):
                x, _ = sf.read(os.path.join(args.wrong, fn), dtype="float32")
                wrong += stress_entries(eng.analyze(x, os.path.splitext(fn)[0]))
        print(f"wrong-stress words: {len(wrong)}")
        for m in args.margins:
            print(f"margin {m:.2f}: hit rate {flag_rate(wrong, m):.3f}")


if __name__ == "__main__":
    asyncio.run(main())
