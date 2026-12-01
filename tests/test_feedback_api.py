import json


def make_client(fake_engine, path):
    from fastapi.testclient import TestClient
    from phonolens_app import build_api
    return TestClient(build_api(fake_engine, feedback_path=str(path)))


GOOD = {"text": "The thin vest", "word": "vest", "expected": "v", "heard": "w",
        "score": 61.5, "status": "error", "comment": "I said V"}


def test_feedback_appends_one_json_line_without_audio(fake_engine, tmp_path):
    path = tmp_path / "fb" / "disputes.jsonl"
    c = make_client(fake_engine, path)
    assert c.post("/feedback", json=GOOD).status_code == 200
    assert c.post("/feedback", json={**GOOD, "comment": ""}).status_code == 200
    lines = path.read_text(encoding="utf-8").splitlines()
    assert len(lines) == 2
    row = json.loads(lines[0])
    assert row["word"] == "vest" and row["heard"] == "w" and "t" in row
    assert "audio" not in row


def test_feedback_rejects_bad_input(fake_engine, tmp_path):
    c = make_client(fake_engine, tmp_path / "d.jsonl")
    assert c.post("/feedback", json={**GOOD, "status": "hacked"}).status_code == 422
    assert c.post("/feedback", json={**GOOD, "comment": "x" * 600}).status_code == 422
    assert c.post("/feedback", json={"word": "vest"}).status_code == 422
