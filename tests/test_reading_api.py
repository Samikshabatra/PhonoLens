import numpy as np


def _lp_for(phones, frames_per_phone=4, gap=2):
    """CTC log-probs that 'hear' exactly these phones."""
    import phonolens_core as pc
    seq = []
    for p in phones:
        seq += [pc.PH2ID[p]] * frames_per_phone + [0] * gap
    lp = np.full((len(seq), len(pc.PH2ID) + 1), -10.0, dtype=np.float32)
    lp[np.arange(len(seq)), seq] = 0.0
    return lp


def test_reading_endpoint_reports_words(fake_engine, wav_bytes):
    from fastapi.testclient import TestClient
    from phonolens_app import build_api
    heard = ["ð", "ʌ", "k", "æ", "t", "s", "æ", "t"]          # "The cat sat" read, "on the mat" not reached
    fake_engine.log_probs = lambda wav: _lp_for(heard)
    c = TestClient(build_api(fake_engine))
    r = c.post("/reading", data={"text": "The cat sat on the mat.", "level": "6-8"},
               files={"audio": ("a.wav", wav_bytes, "audio/wav")})
    assert r.status_code == 200, r.text
    j = r.json()
    assert [w["status"] for w in j["words"]] == ["correct", "correct", "correct", "not_reached", "not_reached", "not_reached"]
    assert j["summary"]["correct"] == 3 and j["summary"]["reached"] == 3
    assert j["band"] in ("on_track", "building", "needs_support")


def test_reading_endpoint_no_speech_is_422(fake_engine, wav_bytes):
    from fastapi.testclient import TestClient
    from phonolens_app import build_api
    fake_engine.log_probs = lambda wav: np.zeros((50, 40), dtype=np.float32)   # blank everywhere
    c = TestClient(build_api(fake_engine))
    r = c.post("/reading", data={"text": "The cat sat.", "level": "6-8"}, files={"audio": ("a.wav", wav_bytes, "audio/wav")})
    assert r.status_code == 422


def test_reading_endpoint_rejects_text_without_words(fake_engine, wav_bytes):
    from fastapi.testclient import TestClient
    from phonolens_app import build_api
    c = TestClient(build_api(fake_engine))
    r = c.post("/reading", data={"text": "123 ...", "level": "6-8"}, files={"audio": ("a.wav", wav_bytes, "audio/wav")})
    assert r.status_code == 422
