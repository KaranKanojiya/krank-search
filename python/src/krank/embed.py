"""Embeddings with fastembed (ONNX on CPU, no PyTorch), cached on disk per model.

A bi-encoder turns each product and each query into a vector independently; similar meaning lands
close together, so vector search finds "thermos" for "keeps coffee hot". Product vectors are
computed once and cached, because re-embedding ~100k products takes minutes.
"""

from __future__ import annotations

import json
import re
import time
from pathlib import Path

import numpy as np

# Instructions some models expect in front of a search query (documents get none).
QUERY_PREFIX = {
    "BAAI/bge-small-en-v1.5": "Represent this sentence for searching relevant passages: ",
    "BAAI/bge-base-en-v1.5": "Represent this sentence for searching relevant passages: ",
}


class Embedder:
    def __init__(self, model: str):
        self.model = model
        self._encoder = None

    def _load(self):
        if self._encoder is None:
            from fastembed import TextEmbedding  # slow import, first use only
            self._encoder = TextEmbedding(self.model)
        return self._encoder

    @property
    def dimensions(self) -> int:
        return len(self.queries(["x"])[0])

    def documents(self, texts: list[str], batch_size: int = 128) -> np.ndarray:
        vectors = np.array(list(self._load().embed(texts, batch_size=batch_size)), dtype=np.float32)
        return _normalise(vectors)

    def queries(self, texts: list[str]) -> np.ndarray:
        prefix = QUERY_PREFIX.get(self.model, "")
        vectors = np.array(list(self._load().embed([prefix + t for t in texts])), dtype=np.float32)
        return _normalise(vectors)


def _normalise(vectors: np.ndarray) -> np.ndarray:
    norms = np.linalg.norm(vectors, axis=1, keepdims=True)
    return vectors / np.maximum(norms, 1e-12)


def _slug(model: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", model.lower()).strip("-")


def cached_document_vectors(embedder: Embedder, ids: list[str], texts: list[str], cache_dir: Path,
                            log=print) -> np.ndarray:
    """Product vectors in `ids` order, computed once per model and corpus."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    vec_path = cache_dir / f"{_slug(embedder.model)}.npy"
    meta_path = cache_dir / f"{_slug(embedder.model)}.json"
    if vec_path.exists() and meta_path.exists():
        meta = json.loads(meta_path.read_text())
        if meta.get("ids_count") == len(ids) and meta.get("first") == ids[0] and meta.get("last") == ids[-1]:
            log(f"embeddings: using cache {vec_path.name} ({len(ids)} products)")
            return np.load(vec_path)
    log(f"embeddings: {embedder.model} on {len(ids)} products (one-off; cached afterwards)")
    start = time.perf_counter()
    vectors = embedder.documents(texts)
    elapsed = time.perf_counter() - start
    np.save(vec_path, vectors)
    meta_path.write_text(json.dumps({"model": embedder.model, "ids_count": len(ids), "first": ids[0],
                                     "last": ids[-1], "seconds": round(elapsed, 1),
                                     "dimensions": int(vectors.shape[1])}, indent=2) + "\n")
    log(f"embeddings: done in {elapsed:.0f} s ({len(ids) / max(elapsed, 1e-9):.0f} products/s)")
    return vectors
