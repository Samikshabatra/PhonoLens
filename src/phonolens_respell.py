"""Plain-English respelling of a word's phones, e.g. vegetable -> "VEJ-tuh-bul".

One syllable per vowel. Between two vowels, the last consonant starts the next syllable and
the rest close the previous one. The syllable with primary stress (1) is written in capitals.
"""
from phonolens_core import VOWELS

_VOWEL_TEXT = {"ɑ": "ah", "æ": "a", "ɔ": "aw", "aʊ": "ow", "aɪ": "eye", "ɛ": "e", "ɝ": "er",
               "eɪ": "ay", "ɪ": "i", "i": "ee", "oʊ": "oh", "ɔɪ": "oy", "ʊ": "uu", "u": "oo"}
_CONS_TEXT = {"θ": "th", "ð": "dh", "ʃ": "sh", "ʒ": "zh", "tʃ": "ch", "dʒ": "j", "ŋ": "ng",
              "ɹ": "r", "j": "y", "ɡ": "g", "h": "h"}


def syllables(phones, stress):
    """Split a word into syllables.

    Returns a list of {"phones": [...], "stress": int | None, "vowel_index": int}, where
    vowel_index indexes the word's phone list. A word without vowels gives one pseudo-syllable
    with vowel_index -1.
    """
    vidx = [i for i, p in enumerate(phones) if p in VOWELS]
    if not vidx:
        return [{"phones": list(phones), "stress": None, "vowel_index": -1}] if phones else []
    starts = [0]
    for a, b in zip(vidx, vidx[1:]):
        starts.append(b - 1 if b - a > 1 else b)   # last consonant between vowels goes next
    ends = starts[1:] + [len(phones)]
    return [{"phones": list(phones[s:e]), "stress": stress[v], "vowel_index": v}
            for s, e, v in zip(starts, ends, vidx)]


def _syllable_text(syl):
    out, ph = [], syl["phones"]
    for i, p in enumerate(ph):
        if p == "ʌ":
            out.append("u" if i < len(ph) - 1 else "uh")   # closed vs open syllable
        elif p in _VOWEL_TEXT:
            out.append(_VOWEL_TEXT[p])
        else:
            out.append(_CONS_TEXT.get(p, p))
    return "".join(out)


def respell(phones, stress):
    """Respelling such as "VEJ-tuh-bul"; the primary-stressed syllable is upper-case."""
    syls = syllables(phones, stress)
    parts = []
    for s in syls:
        t = _syllable_text(s)
        stressed = s["stress"] == 1 or (len(syls) == 1 and s["stress"] in (1, 2))
        parts.append(t.upper() if stressed else t)
    return "-".join(parts)
