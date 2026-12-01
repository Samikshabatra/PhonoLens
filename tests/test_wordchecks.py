from phonolens_wordchecks import find_insertions


def test_island_with_s():
    canon = ["aɪ", "l", "ʌ", "n", "d"]
    out = find_insertions(canon, [0] * 5, ["aɪ", "s", "l", "ʌ", "n", "d"])
    assert out == [{"word_index": 0, "phone": "s", "before_pos": 1}]


def test_school_prothetic_vowel():
    canon = ["ð", "ʌ", "s", "k", "u", "l"]
    out = find_insertions(canon, [0, 0, 1, 1, 1, 1], ["ð", "ʌ", "ɪ", "s", "k", "u", "l"])
    assert out == [{"word_index": 1, "phone": "ɪ", "before_pos": 2}]


def test_edges_and_between_words_ignored():
    canon = ["v", "ɛ", "s", "t", "w", "ɑ", "z"]
    word_of = [0, 0, 0, 0, 1, 1, 1]
    assert find_insertions(canon, word_of, ["ʌ", "v", "ɛ", "s", "t", "ʌ", "w", "ɑ", "z", "ʌ"]) == []


def test_empty_inputs():
    assert find_insertions([], [], []) == []
    assert find_insertions(["v"], [0], []) == []
