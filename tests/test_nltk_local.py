"""The pronunciation dictionary must load from the project folder, not AppData.

Servers started by a packaged app (e.g. the Claude desktop app) see a redirected AppData path,
which NLTK's path security check rejects, so /pronounce failed with a 500.
"""
import os


def test_g2p_loads_dictionary_from_project_folder():
    import nltk
    import phonolens_core as pc
    assert pc.text_to_phones("vest") == ["v", "ɛ", "s", "t"]
    assert os.path.normcase(nltk.data.path[0]) == os.path.normcase(pc.NLTK_DIR)
    assert os.path.isdir(os.path.join(pc.NLTK_DIR, "corpora", "cmudict"))
