"""Search methods: BM25, vector (HNSW) and hybrid, each as an OpenSearch request.

BM25 scores keyword overlap (rare query words matter more, long fields count less). Vector search
asks the HNSW graph for the products whose embeddings are nearest the query's. Hybrid runs both
in one `hybrid` query, and a search pipeline fuses the two ranked lists: either reciprocal rank
fusion (ranks only) or min-max normalisation plus a weighted mean of the scores.
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from typing import Callable

import numpy as np
from opensearchpy import OpenSearch

from krank.embed import Embedder
from krank.rerank import SOURCE_FIELDS, Reranker, rerank_text
from krank.understand import Understanding

# Field boosts for keyword search: a word in the title says more than one in the description.
BOOSTS = {"title": 3.0, "brand": 2.0, "color": 1.0, "bullets": 1.0, "description": 0.5}
RRF_RANK_CONSTANT = 60
MAX_SIZE = 200
MAX_QUERY_CHARS = 300


def _fields() -> list[str]:
    return [f"{name}^{boost:g}" for name, boost in BOOSTS.items()]


def bm25_query(text: str, kind: str = "cross_fields") -> dict:
    if kind == "title":
        return {"match": {"title": {"query": text}}}
    body = {"query": text, "fields": _fields(), "type": kind}
    if kind == "best_fields":
        body["tie_breaker"] = 0.3
    return {"multi_match": body}


def knn_query(vector: np.ndarray, k: int, exclude: tuple[str, ...] = ()) -> dict:
    # ef_search: candidates explored per query; higher finds closer neighbours at some latency cost
    params = {"vector": vector.round(6).tolist(), "k": k, "method_parameters": {"ef_search": max(100, k)}}
    if exclude:  # filtered during the graph search, so k results still come back
        params["filter"] = {"bool": {"must_not": exclusions(exclude)}}
    return {"knn": {"embedding": params}}


def exclusions(exclude: tuple[str, ...]) -> list[dict]:
    """Products whose title contains an unwanted phrase ("mesh liner") are left out."""
    return [{"match_phrase": {"title": phrase}} for phrase in exclude]


def without(query: dict, exclude: tuple[str, ...]) -> dict:
    return {"bool": {"must": [query], "must_not": exclusions(exclude)}} if exclude else query


def pipeline_name(fusion: str, bm25_weight: float | None = None) -> str:
    if fusion == "rrf":
        return f"krank-rrf-{RRF_RANK_CONSTANT}"
    return f"krank-minmax-{round(bm25_weight * 100):03d}"


def pipeline_body(fusion: str, bm25_weight: float | None = None) -> dict:
    if fusion == "rrf":
        processor = {"score-ranker-processor": {
            "combination": {"technique": "rrf", "rank_constant": RRF_RANK_CONSTANT}}}
    else:
        processor = {"normalization-processor": {
            "normalization": {"technique": "min_max"},
            "combination": {"technique": "arithmetic_mean",
                            "parameters": {"weights": [bm25_weight, round(1 - bm25_weight, 4)]}}}}
    return {"description": f"KRank hybrid fusion: {fusion}", "phase_results_processors": [processor]}


@dataclass(frozen=True)
class Method:
    """One way of searching. `kind` is bm25, vector or hybrid; `rerank_depth` > 0 reranks that many."""
    name: str
    kind: str
    bm25: str = "cross_fields"
    fusion: str | None = None
    bm25_weight: float | None = None
    rerank_depth: int = 0
    reranker: str = "base"  # "base" (MS MARCO) or "esci" (fine-tuned on ESCI train queries)
    understand: bool = False  # phase 3: an LLM splits negations ("without X") before retrieval

    @property
    def pipeline(self) -> str | None:
        return pipeline_name(self.fusion, self.bm25_weight) if self.kind == "hybrid" else None


METHODS = {
    m.name: m for m in [
        Method("bm25-title", "bm25", bm25="title"),
        Method("bm25-best-fields", "bm25", bm25="best_fields"),
        Method("bm25", "bm25", bm25="cross_fields"),
        Method("vector", "vector"),
        Method("hybrid-rrf", "hybrid", fusion="rrf"),
        Method("hybrid-minmax", "hybrid", fusion="minmax", bm25_weight=0.5),
        Method("hybrid-minmax-rerank", "hybrid", fusion="minmax", bm25_weight=0.5, rerank_depth=10),
        Method("hybrid-minmax-rerank-esci", "hybrid", fusion="minmax", bm25_weight=0.5, rerank_depth=10,
               reranker="esci"),
        Method("hybrid-minmax-understand", "hybrid", fusion="minmax", bm25_weight=0.5, understand=True),
        Method("hybrid-minmax-rerank-esci-understand", "hybrid", fusion="minmax", bm25_weight=0.5, rerank_depth=10,
               reranker="esci", understand=True),
    ]
}


def minmax_method(bm25_weight: float) -> Method:
    return Method(f"hybrid-minmax-{bm25_weight:.2f}", "hybrid", fusion="minmax", bm25_weight=bm25_weight)


def rerank_method(base: Method, depth: int, reranker: str = "base") -> Method:
    suffix = "" if reranker == "base" else f"-{reranker}"
    return replace(base, name=f"{base.name}-rerank{suffix}-{depth}", rerank_depth=depth, reranker=reranker)


def identity(text: str) -> str:
    return text


@dataclass
class Searcher:
    client: OpenSearch
    index: str
    embedder: Embedder
    reranker: Reranker | None = None
    rerankers: dict[str, Reranker] = field(default_factory=dict)  # extra rerankers by name, e.g. "esci"
    understander: Callable[[str], Understanding] | None = None
    # Query understanding hook (phase 3): rewrites the query before retrieval. Identity for now.
    rewrite: Callable[[str], str] = identity
    _vectors: dict[str, np.ndarray] = field(default_factory=dict)
    _pipelines: set[str] = field(default_factory=set)

    def prepare(self, texts: list[str]) -> None:
        """Embed many queries in one batch (much faster than one at a time)."""
        missing = [t for t in dict.fromkeys(texts) if t not in self._vectors]
        if missing:
            self._vectors.update(zip(missing, self.embedder.queries(missing)))

    def _vector(self, text: str) -> np.ndarray:
        self.prepare([text])
        return self._vectors[text]

    def _ensure_pipeline(self, method: Method) -> None:
        name = method.pipeline
        if name and name not in self._pipelines:
            self.client.transport.perform_request(
                "PUT", f"/_search/pipeline/{name}", body=pipeline_body(method.fusion, method.bm25_weight))
            self._pipelines.add(name)

    def body(self, text: str, method: Method, size: int, exclude: tuple[str, ...] = ()) -> dict:
        if method.kind == "bm25":
            query = without(bm25_query(text, method.bm25), exclude)
        elif method.kind == "vector":
            query = knn_query(self._vector(text), size, exclude)
        else:
            query = {"hybrid": {"queries": [without(bm25_query(text, method.bm25), exclude),
                                            knn_query(self._vector(text), size, exclude)],
                                "pagination_depth": size}}
        source = SOURCE_FIELDS if method.rerank_depth else False
        return {"size": size, "_source": source, "query": query}

    def search(self, text: str, method: Method, size: int = 100) -> list[tuple[str, float]]:
        text = text.strip()
        if not text or len(text) > MAX_QUERY_CHARS:
            raise ValueError(f"query must be 1-{MAX_QUERY_CHARS} characters")
        if not 1 <= size <= MAX_SIZE:
            raise ValueError(f"size must be 1-{MAX_SIZE}")
        text = self.rewrite(text)
        exclude: tuple[str, ...] = ()
        if method.understand:
            if self.understander is None:
                raise RuntimeError("this method understands queries, but the searcher has no understander")
            understood = self.understander(text)
            text, exclude = understood.search, understood.exclude
        self._ensure_pipeline(method)
        params = {"search_pipeline": method.pipeline} if method.pipeline else None
        fetch = max(size, method.rerank_depth)
        hits = self.client.search(index=self.index, body=self.body(text, method, fetch, exclude), params=params)["hits"]["hits"]
        if method.rerank_depth:
            hits = self._rerank(text, hits, method.rerank_depth, method.reranker)
        return [(h["_id"], h["_score"]) for h in hits[:size]]

    def _rerank(self, text: str, hits: list[dict], depth: int, name: str = "base") -> list[dict]:
        """Reorder the top `depth` hits by cross-encoder score; the rest keep their order below them."""
        reranker = self.reranker if name == "base" else self.rerankers.get(name)
        if reranker is None:
            raise RuntimeError(f"this method reranks with {name!r}, but the searcher has no such reranker"
                               + (" (run `make train-rerank`)" if name == "esci" else ""))
        head, tail = hits[:depth], hits[depth:]
        scores = reranker.scores(text, [rerank_text(h.get("_source", {})) for h in head])
        head = [{**h, "_score": s} for h, s in zip(head, scores)]
        head.sort(key=lambda h: h["_score"], reverse=True)
        floor = min((h["_score"] for h in head), default=0.0)
        # Tail scores come from a different scale; place them strictly below the reranked head.
        return head + [{**h, "_score": floor - 1 - i} for i, h in enumerate(tail)]
