"""Interview transcriber on the transformers (PyTorch) Whisper pipeline.

faster-whisper's native libraries (ctranslate2, av) are blocked by Windows Smart App Control on
some machines, so the transcriber uses transformers + torch, which the main model already needs.
These tests use a stand-in pipeline, so no model download is needed.
"""
import numpy as np

from phonolens_speak import Transcriber, segments_from_words


class FakePipe:
    def __init__(self, chunks):
        self.chunks, self.calls = chunks, []

    def __call__(self, audio, **kw):
        self.calls.append(kw)
        return {"text": "".join(c["text"] for c in self.chunks), "chunks": self.chunks}


def test_words_and_segments_from_the_pipeline():
    pipe = FakePipe([{"text": " Hello", "timestamp": (0.0, 0.4)}, {"text": " there.", "timestamp": (0.5, 0.9)},
                     {"text": " I", "timestamp": (2.4, 2.5)}, {"text": " am", "timestamp": (2.6, 2.8)},
                     {"text": " Priya.", "timestamp": (2.9, None)}])
    tr = Transcriber(pipe=pipe)
    words, segs = tr(np.zeros(16000 * 4, dtype=np.float32))
    assert [w["word"] for w in words] == ["Hello", "there.", "I", "am", "Priya."]
    assert words[-1]["end"] > words[-1]["start"]                     # missing end time filled in
    assert [s["text"] for s in segs] == ["Hello there.", "I am Priya."]
    assert pipe.calls[0]["return_timestamps"] == "word"
    # Whisper's own long-form decoding: the pipeline's experimental 30 s chunking dropped about a
    # third of the words of a 66 s answer.
    assert "chunk_length_s" not in pipe.calls[0]
    assert tr.loaded


def test_filler_prompt_is_passed_when_available():
    pipe = FakePipe([{"text": " Um", "timestamp": (0.0, 0.3)}])
    tr = Transcriber(pipe=pipe, prompt_ids="PROMPT")
    tr(np.zeros(16000, dtype=np.float32))
    gk = pipe.calls[0]["generate_kwargs"]
    assert gk["prompt_ids"] == "PROMPT" and gk["prompt_condition_type"] == "first-segment"


def test_empty_answer_gives_no_words():
    tr = Transcriber(pipe=FakePipe([]))
    assert tr(np.zeros(16000, dtype=np.float32)) == ([], [])


def test_segments_split_at_long_pauses_and_length():
    w = lambda t, a: {"word": t, "start": a, "end": a + 0.3}
    words = [w("a", 0.0), w("b", 0.4), w("c", 2.0), *[w("x", 3.0 + i * 0.4) for i in range(60)]]
    segs = segments_from_words(words, gap_s=0.8, max_s=15.0)
    assert segs[0]["text"] == "a b"
    assert all(s["end"] - s["start"] <= 15.0 + 0.5 for s in segs)
    assert sum(len(s["text"].split()) for s in segs) == len(words)
