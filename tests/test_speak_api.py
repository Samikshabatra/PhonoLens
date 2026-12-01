"""POST /speak with a fake transcriber and the fake engine (no models)."""
import json

import pytest


class FakeTranscriber:
    def __init__(self, text="Um I built a weather app for my college project", start=0.0):
        self.loaded = False
        t, self.words = start, []
        for w in text.split():
            self.words.append({"word": w, "start": round(t, 2), "end": round(t + 0.06, 2)})
            t += 0.08
        self.segments = [{"start": self.words[0]["start"], "end": self.words[-1]["end"], "text": text}] if self.words else []

    def __call__(self, wav):
        self.loaded = True
        return self.words, self.segments


@pytest.fixture
def speak_client(fake_engine):
    from fastapi.testclient import TestClient
    from phonolens_app import build_api
    tr = FakeTranscriber()
    return TestClient(build_api(fake_engine, transcriber=tr)), tr


def post(c, wav_bytes, **data):
    return c.post("/speak", data=data, files={"audio": ("a.wav", wav_bytes, "audio/wav")})


def test_speak_returns_all_metrics(speak_client, fake_engine, wav_bytes):
    c, _ = speak_client
    r = post(c, wav_bytes, prompt="about_you")
    assert r.status_code == 200, r.text
    j = r.json()
    assert set(j["metrics"]) == {"pace", "pauses", "fillers", "variety", "clarity"}
    assert j["metrics"]["fillers"]["breakdown"] == {"um": 1}
    assert j["prompt"] == "about_you"
    assert j["transcript"][0]["kind"] == "filler"
    assert "caveat" in j
    # pronunciation clarity runs on the transcript with fillers left out
    assert fake_engine.calls and fake_engine.calls[0]["text"] == "I built a weather app for my college project"
    json.dumps(j, allow_nan=False)


def test_speak_too_little_speech_is_422(fake_engine, wav_bytes):
    from fastapi.testclient import TestClient
    from phonolens_app import build_api
    c = TestClient(build_api(fake_engine, transcriber=FakeTranscriber("um hello")))
    r = post(c, wav_bytes)
    assert r.status_code == 422 and "hear" in r.json()["detail"]


def test_health_reports_whisper_state(speak_client, wav_bytes):
    c, tr = speak_client
    assert c.get("/health").json()["whisper"] == "not_loaded"
    post(c, wav_bytes)
    assert c.get("/health").json()["whisper"] == "loaded"


def test_bad_audio_is_400(speak_client):
    c, _ = speak_client
    r = c.post("/speak", files={"audio": ("a.wav", b"not audio", "audio/wav")})
    assert r.status_code == 400


def test_speak_rejects_reading_the_question_back(fake_engine, wav_bytes):
    from fastapi.testclient import TestClient
    from phonolens_app import build_api
    c = TestClient(build_api(fake_engine, transcriber=FakeTranscriber("what are your strengths and weaknesses")))
    r = post(c, wav_bytes, question="What are your strengths and weaknesses?")
    assert r.status_code == 422 and "answer" in r.json()["detail"].lower()
