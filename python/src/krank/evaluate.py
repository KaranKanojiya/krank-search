"""Run search methods over labelled queries and report NDCG@10, MRR@10, recall@100 and latency."""

from __future__ import annotations

import json
import statistics
import time
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

from krank import metrics
from krank.gate import fingerprint
from krank.data import iter_products, load_qrels, load_queries
from krank.querytypes import tags
from krank.search import Method, Searcher

METRICS = ("ndcg@10", "mrr@10", "recall@100", "judged@10")


def _percentile(values: list[float], p: float) -> float:
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, round(p * (len(ordered) - 1)))]


def _brands(subset_dir: Path) -> dict[str, str]:
    return {p["product_id"]: p["brand"] for p in iter_products(subset_dir)}


def run(searcher: Searcher, subset_dir: Path, split: str, methods: list[Method], limit: int | None = None,
        log=print) -> dict:
    queries = load_queries(subset_dir, split)[:limit]
    qrels = load_qrels(subset_dir)
    brands = _brands(subset_dir)
    query_tags = {}
    for q in queries:
        exact_brands = {brands.get(pid, "") for pid, l in qrels[q["query_id"]].items() if l == "E"}
        query_tags[q["query_id"]] = tags(q["query"], exact_brands - {""})

    start = time.perf_counter()
    searcher.prepare([q["query"] for q in queries])
    embed_batch_ms = (time.perf_counter() - start) * 1000 / max(len(queries), 1)

    results = {"split": split, "queries": len(queries),
               "created": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
               "code_fingerprint": fingerprint(),
               "embedding_ms_per_query_batched": round(embed_batch_ms, 2), "methods": {}}
    per_query: dict[str, dict[str, dict[str, float]]] = {}
    for method in methods:
        rows, latencies = [], []
        searcher.search(queries[0]["query"], method)  # warm-up: pipeline creation, caches
        for q in queries:
            t0 = time.perf_counter()
            ranked = [pid for pid, _ in searcher.search(q["query"], method, size=100)]
            latencies.append((time.perf_counter() - t0) * 1000)
            s = metrics.score(ranked, qrels[q["query_id"]])
            rows.append((q["query_id"], s))
            per_query.setdefault(q["query_id"], {})[method.name] = s
        overall = {m: round(statistics.fmean(s[m] for _, s in rows), 4) for m in METRICS}
        by_tag: dict[str, list[float]] = defaultdict(list)
        for qid, s in rows:
            for t in query_tags[qid]:
                by_tag[t].append(s["ndcg@10"])
        results["methods"][method.name] = {
            **overall,
            "p50_ms": round(_percentile(latencies, 0.5), 1),
            "p95_ms": round(_percentile(latencies, 0.95), 1),
            "ndcg@10_by_tag": {t: round(statistics.fmean(v), 4) for t, v in sorted(by_tag.items())},
        }
        log(f"  {method.name:<22} ndcg@10 {overall['ndcg@10']:.4f}  mrr@10 {overall['mrr@10']:.4f}  "
            f"recall@100 {overall['recall@100']:.4f}  p50 {results['methods'][method.name]['p50_ms']} ms")
    results["tag_counts"] = {t: sum(t in ts for ts in query_tags.values())
                             for t in sorted({t for ts in query_tags.values() for t in ts})}
    results["examples"] = _examples(queries, per_query)
    return results


def _examples(queries: list[dict], per_query: dict, n: int = 5) -> dict:
    """Queries where keyword and vector search disagree most: the clearest illustration of each."""
    if not all({"bm25", "vector"} <= set(v) for v in per_query.values()):
        return {}
    text = {q["query_id"]: q["query"] for q in queries}
    diffs = sorted(((v["bm25"]["ndcg@10"] - v["vector"]["ndcg@10"], qid) for qid, v in per_query.items()))
    pick = lambda items: [{"query": text[qid], "bm25": round(per_query[qid]["bm25"]["ndcg@10"], 3),
                           "vector": round(per_query[qid]["vector"]["ndcg@10"], 3)} for _, qid in items]
    return {"bm25_wins": pick(reversed(diffs[-n:])), "vector_wins": pick(diffs[:n])}


def save(results: dict, evals_dir: Path, name: str) -> Path:
    out = evals_dir / "results" / f"{name}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(results, indent=2) + "\n")
    return out
