"""Tag queries by shape, so results can be broken down by where each method wins.

Tags are deterministic and may overlap (a query can be both "brand" and "number").
"""

from __future__ import annotations

import re

_NUMBER = re.compile(r"\d")
_NEGATION = re.compile(r"\b(no|not|non|without|free)\b|\w-free\b", re.IGNORECASE)
_WORD = re.compile(r"[a-z0-9]+")


def _words(text: str) -> list[str]:
    return _WORD.findall(text.lower())


def tags(query: str, exact_brands: set[str] = frozenset()) -> list[str]:
    """Tags for one query.

    `exact_brands` are the brands of the products labelled Exact for this query; the query is
    tagged "brand" when it names one of them (a whole-word match of the brand's words).
    """
    words = _words(query)
    out = []
    if len(words) <= 2:
        out.append("short (1-2 words)")
    elif len(words) >= 6:
        out.append("long (6+ words)")
    else:
        out.append("medium (3-5 words)")
    if _NUMBER.search(query):
        out.append("has a number")
    if _NEGATION.search(query):
        out.append("negation")
    text = " " + " ".join(words) + " "
    for brand in exact_brands:
        brand_words = _words(brand)
        if brand_words and len("".join(brand_words)) >= 3 and f" {' '.join(brand_words)} " in text:
            out.append("names a brand")
            break
    return out
