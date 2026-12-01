from phonolens_core import arpabet_to_phones_stress
from phonolens_respell import respell, syllables


def R(arpa):
    return respell(*arpabet_to_phones_stress(arpa.split()))


def test_stress_digits_kept():
    ph, st = arpabet_to_phones_stress("V EH1 S T".split())
    assert ph == ["v", "ɛ", "s", "t"] and st == [None, 1, None, None]


def test_respell_examples():
    assert R("V EH1 S T") == "VEST"
    assert R("W EH1 S T") == "WEST"
    assert R("V EH1 JH T AH0 B AH0 L") == "VEJ-tuh-bul"
    assert R("AY1 L AH0 N D") == "EYE-lund"
    assert R("DH AH0") == "dhuh"


def test_syllable_split_last_consonant_goes_next():
    sy = syllables(*arpabet_to_phones_stress("K AH1 M F ER0 T AH0 B AH0 L".split()))
    assert [s["stress"] for s in sy] == [1, 0, 0, 0]
    assert len(sy) == 4


def test_no_vowel_word_does_not_crash():
    assert respell(["s", "t"], [None, None]) == "st"
