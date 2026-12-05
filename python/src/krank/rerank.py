"""Cross-encoder reranking of the top results.

A bi-encoder (vector search) embeds the query and each product separately, so it cannot compare
their words directly. A cross-encoder reads the query and one product together and outputs one
relevance score: much more accurate, but far too slow to run over 85k products. So the first
stage retrieves candidates cheaply and the cross-encoder reorders only the top few dozen.
"""

from __future__ import annotations

from krank.text import clean

DEFAULT_MODEL = "Xenova/ms-marco-MiniLM-L-6-v2"
SOURCE_FIELDS = ["title", "brand", "color", "bullets"]


def rerank_text(product: dict) -> str:
    """Short product text: cross-encoder cost grows with length, and the title carries most signal."""
    parts = [product.get("title", ""), product.get("brand", ""), product.get("color", ""),
             clean(product.get("bullets"), 200)]
    return " | ".join(p for p in parts if p)


class Reranker:
    def __init__(self, model: str = DEFAULT_MODEL):
        self.model = model
        self._encoder = None

    def _load(self):
        if self._encoder is None:
            from fastembed.rerank.cross_encoder import TextCrossEncoder  # slow import, first use only
            self._encoder = TextCrossEncoder(self.model)
        return self._encoder

    def scores(self, query: str, texts: list[str]) -> list[float]:
        if not texts:
            return []
        return [float(s) for s in self._load().rerank(query, texts, batch_size=64)]
