"""Shared pytest fixtures for PhonoLens.

Fast tests use `client` (FastAPI app around a fake engine) and never load the model.
Slow tests use `engine` and `wav(name)`; they skip when model files or audio fixtures are missing.
"""
import io
import os
import sys

import numpy as np
import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "src")
if SRC not in sys.path:
    sys.path.insert(0, SRC)

AUDIO_DIR = os.path.join(ROOT, "tests", "fixtures", "audio")
SR = 16000


class FakeEngine:
    """Stands in for phonolens_app.Engine in endpoint tests."""

    def __init__(self):
        self.device = "cpu"
        self.scorer = None
        self.norms = {}
        self.thresholds = {"_global": 0.0}
        self.calls = []

    def analyze(self, wav, text, alternatives=None):
        self.calls.append({"text": text, "alternatives": alternatives})
        return {"text": text, "overall": 90.0,
                "summary": {"total": 0, "correct": 0, "variant": 0, "almost": 0, "error": 0,
                            "extra": 0, "stress": 0},
                "words": [], "phones": [], "vowels": [], "tips": [],
                "recognised": "", "expected": ""}


@pytest.fixture
def fake_engine():
    return FakeEngine()


@pytest.fixture
def client(fake_engine):
    from fastapi.testclient import TestClient
    from phonolens_app import build_api
    return TestClient(build_api(fake_engine))


@pytest.fixture
def wav_bytes():
    import soundfile as sf
    t = np.arange(SR) / SR
    buf = io.BytesIO()
    sf.write(buf, (0.3 * np.sin(2 * np.pi * 220 * t)).astype(np.float32), SR, format="WAV")
    return buf.getvalue()


@pytest.fixture(scope="session")
def engine():
    model = os.environ.get("PHONOLENS_MODEL", os.path.join(SRC, "phonolens-ft"))
    assets = os.environ.get("PHONOLENS_ASSETS", os.path.join(SRC, "phonolens-app"))
    if not os.path.isdir(model):
        pytest.skip("model files not present")
    from phonolens_app import Engine
    return Engine(model, assets)


@pytest.fixture
def wav():
    import soundfile as sf

    def load(name):
        path = os.path.join(AUDIO_DIR, f"{name}.wav")
        if not os.path.exists(path):
            pytest.skip(f"audio fixture {name}.wav missing (run tests/fixtures/make_fixtures.py)")
        x, sr = sf.read(path, dtype="float32")
        assert sr == SR
        return x
    return load
