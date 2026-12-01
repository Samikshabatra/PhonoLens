def test_pronounce_has_respell(client):
    w = client.get("/pronounce", params={"text": "The thin vest"}).json()["words"]
    assert [x["respell"] for x in w][-1] == "VEST"
    assert all("stress" in x for x in w)


def test_pronounce_survives_odd_text(client):
    r = client.get("/pronounce", params={"text": "I'm 3 PCs late! AI don't"})
    assert r.status_code == 200
    words = [x["word"] for x in r.json()["words"]]
    assert "3" not in words and "PCs" in words


def test_acronym_stressed_on_last_letter(client):
    w = client.get("/pronounce", params={"text": "AI"}).json()["words"][0]
    assert w["respell"] == "ay-EYE"


def test_heard_respell_substitutes_phone():
    from phonolens_app import heard_respell
    assert heard_respell(["v", "ɛ", "s", "t"], [None, 1, None, None], 0, "w") == "WEST"
    assert heard_respell(["v", "ɛ", "s", "t"], [None, 1, None, None], 3, "-") == "VES"
