from krank.querytypes import tags
from krank.text import clean, embedding_text


def test_length_tags():
    assert "short (1-2 words)" in tags("usb cable")
    assert "medium (3-5 words)" in tags("usb c charging cable")
    assert "long (6+ words)" in tags("something to keep my coffee hot all day")


def test_number_and_negation():
    assert "has a number" in tags("iphone 15 case")
    assert "negation" in tags("shampoo without sulfates")
    assert "negation" in tags("sugar-free gum")
    assert "negation" not in tags("freezer bags")


def test_brand_tag_needs_whole_word_match_of_an_exact_brand():
    assert "names a brand" in tags("nike running shoes", {"Nike"})
    assert "names a brand" in tags("under armour hoodie", {"Under Armour"})
    assert "names a brand" not in tags("nikes running", {"Nike"})
    assert "names a brand" not in tags("running shoes", {"Nike"})


def test_clean_strips_html_and_entities():
    assert clean("<p>Soft &amp; warm</p><br>cotton") == "Soft & warm cotton"


def test_clean_cuts_at_word_boundary():
    assert clean("one two three four", limit=9) == "one two"


def test_embedding_text_skips_empty_fields():
    text = embedding_text({"title": "Mug", "brand": "", "color": "Blue", "bullets": "", "description": ""})
    assert text == "Mug | Blue"
