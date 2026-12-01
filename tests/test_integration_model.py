"""Slow tests against the real model. Need src/phonolens-ft, src/phonolens-app and the audio
fixtures from tests/fixtures/make_fixtures.py; they skip otherwise."""
import json

import pytest

pytestmark = pytest.mark.slow


def test_single_word_scores(engine, wav):
    res = engine.analyze(wav("vest"), "vest")
    assert "error" not in res and res["words"][0]["respell"] == "VEST"


def test_single_word_with_long_silence(engine, wav):
    res = engine.analyze(wav("vest_padded"), "vest")
    assert "error" not in res


def test_alternative_never_worse(engine, wav):
    a = engine.analyze(wav("often"), "often")
    b = engine.analyze(wav("often"), "often", alternatives=["AO1 F AH0 N", "AO1 F T AH0 N"])
    assert b["overall"] >= a["overall"] and "pron_used" in b


def test_tts_sentence_has_no_stress_or_extra_flags(engine, wav):
    res = engine.analyze(wav("sentence"), "The thin vest was very warm.")
    assert res["summary"]["extra"] == 0 and res["summary"]["stress"] == 0
    json.dumps(res, allow_nan=False)


def test_tts_word_stress_present_and_not_flagged(engine, wav):
    res = engine.analyze(wav("comfortable"), "comfortable")
    st = res["words"][0]["stress"]
    assert st is not None and st["expected"] == 0 and st["flagged"] is False
    json.dumps(res, allow_nan=False)


def _read(engine, audio, text):
    import os
    from phonolens_app import READING_CONFIG, load_json_config, split_words, word_to_phones
    from phonolens_reading import analyze_reading
    pairs = [(w, ph) for w in split_words(text) if (ph := word_to_phones(w))]
    cfg = load_json_config(READING_CONFIG)
    return analyze_reading(engine.log_probs, audio, 16000, [w for w, _ in pairs], [p for _, p in pairs], cfg)


def _passage():
    import os
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    with open(os.path.join(root, "src", "web", "data", "passages.json"), encoding="utf-8") as f:
        return json.load(f)["passages"][0]["text"]


def test_tts_passage_reads_nearly_all_correct(engine, wav):
    res = _read(engine, wav("passage"), _passage())
    s = res["summary"]
    assert s["reached"] == s["words"] and s["accuracy"] >= 90 and s["wcpm"] > 60
    json.dumps(res, allow_nan=False)


def test_stopping_halfway_marks_rest_not_reached(engine, wav):
    res = _read(engine, wav("passage_half"), _passage())
    statuses = [w["status"] for w in res["words"]]
    n = len(statuses)
    assert statuses[-1] == "not_reached"
    assert statuses.count("not_reached") >= n // 3
    assert "skipped" not in statuses[n * 3 // 4:]


def test_speak_on_tts_answer_returns_all_metrics(engine, wav):
    import time
    from phonolens_app import speak_analysis
    from phonolens_speak import Transcriber, load_config
    x = wav("answer")
    tr = Transcriber()
    t = time.time()
    rep = speak_analysis(engine, tr, x, "about_you", load_config())
    took = time.time() - t
    m = rep["metrics"]
    assert set(m) == {"pace", "pauses", "fillers", "variety", "clarity"}
    assert 100 <= m["pace"]["value"] <= 200
    assert m["fillers"]["breakdown"].get("basically") == 1
    assert m["variety"]["value"] is not None
    assert len(m["clarity"]["words"]) <= 5
    assert rep["words"] >= 40
    print(f"speak report took {took:.1f}s (incl. Whisper load); pace {m['pace']['value']}, "
          f"variety {m['variety']['value']}, unclear {[w['word'] for w in m['clarity']['words']]}")
    json.dumps(rep, allow_nan=False)
