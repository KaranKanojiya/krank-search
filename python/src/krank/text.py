"""Product text cleaning and the text each model sees."""

from __future__ import annotations

import html
import re

_TAG = re.compile(r"<[^>]+>")
_SPACE = re.compile(r"\s+")


def clean(value: str | None, limit: int | None = None) -> str:
    """Strip HTML tags and entities, collapse whitespace, optionally cut at a word boundary."""
    if not value:
        return ""
    text = _SPACE.sub(" ", html.unescape(_TAG.sub(" ", value))).strip()
    if limit is not None and len(text) > limit:
        cut = text[:limit]
        text = cut[: cut.rfind(" ")] if " " in cut else cut
    return text


def embedding_text(product: dict) -> str:
    """What the embedding model reads for one product: the fields a shopper would scan first.

    Title and brand carry most of the meaning; bullets add attributes. Descriptions are long and
    noisy, so only a short head is kept to stay well inside the model's 512-token window.
    """
    parts = [product.get("title", ""), product.get("brand", ""), product.get("color", ""),
             clean(product.get("bullets"), 400), clean(product.get("description"), 200)]
    return " | ".join(p for p in parts if p)
