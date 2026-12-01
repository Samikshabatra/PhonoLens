def test_alts_forwarded(client, fake_engine, wav_bytes):
    r = client.post("/analyze", data={"text": "often", "alts": '["AO1 F AH0 N", "AO1 F T AH0 N"]'},
                    files={"audio": ("a.wav", wav_bytes, "audio/wav")})
    assert r.status_code == 200
    assert fake_engine.calls[-1]["alternatives"] == ["AO1 F AH0 N", "AO1 F T AH0 N"]


def test_no_alts_passes_none(client, fake_engine, wav_bytes):
    r = client.post("/analyze", data={"text": "often"}, files={"audio": ("a.wav", wav_bytes, "audio/wav")})
    assert r.status_code == 200
    assert fake_engine.calls[-1]["alternatives"] is None


def test_bad_alts_json_is_400(client, wav_bytes):
    r = client.post("/analyze", data={"text": "often", "alts": "not json"},
                    files={"audio": ("a.wav", wav_bytes, "audio/wav")})
    assert r.status_code == 400
