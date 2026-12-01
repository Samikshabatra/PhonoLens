"""Create 16 kHz WAV fixtures for the slow tests with the en-IN reference voice (needs internet).

    .venv\\Scripts\\python.exe tests/fixtures/make_fixtures.py
"""
import asyncio
import io
import os
import sys

import numpy as np
import soundfile as sf

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "src"))
OUT = os.path.join(HERE, "audio")
SR = 16000

ITEMS = {"vest": "vest", "comfortable": "comfortable", "often": "often",
         "sentence": "The thin vest was very warm."}

ANSWER = ["I am a final year computer science student. Last semester I built a small app that "
          "helps farmers check the weather and plan their watering.",
          "Basically, I worked on the data pipeline and the dashboard, and I learned how to explain "
          "technical ideas to people who are not engineers."]


def passage_items():
    """Reading fixtures: the first passage read in full, and its first half (a reader who stops early)."""
    import json
    with open(os.path.join(HERE, "..", "..", "src", "web", "data", "passages.json"), encoding="utf-8") as f:
        text = json.load(f)["passages"][0]["text"]
    words = text.split()
    return {"passage": text, "passage_half": " ".join(words[: len(words) // 2])}


async def tts_wav(text, voice="female", rate="normal"):
    """16 kHz float32 audio of `text` from the app's reference voice."""
    import librosa
    from phonolens_app import synthesize
    mp3 = await synthesize(text, voice, rate)
    x, sr = librosa.load(io.BytesIO(mp3), sr=SR, mono=True)
    return x.astype(np.float32)


async def main():
    os.makedirs(OUT, exist_ok=True)
    for name, text in {**ITEMS, **passage_items()}.items():
        x = await tts_wav(text)
        sf.write(os.path.join(OUT, f"{name}.wav"), x, SR)
        if name == "vest":
            pad = np.zeros(SR, dtype=np.float32)
            sf.write(os.path.join(OUT, "vest_padded.wav"), np.concatenate([pad, x, pad]), SR)
    # An interview answer in two parts with a 1.5 s pause between them (TTS text is limited to 300 chars).
    gap = np.zeros(int(1.5 * SR), dtype=np.float32)
    parts = [await tts_wav(t) for t in ANSWER]
    sf.write(os.path.join(OUT, "answer.wav"), np.concatenate([parts[0], gap, parts[1]]), SR)
    print("wrote", sorted(os.listdir(OUT)))


if __name__ == "__main__":
    asyncio.run(main())
