"""Build a laptop-sized, deterministic subset of the Shopping Queries Dataset (ESCI).

ESCI (Apache-2.0, see NOTICE) has real product-search queries, each with up to 40 products that
people labelled Exact, Substitute, Complement or Irrelevant. This module keeps US English queries
from the "small version" (the harder ones), splits them three ways and collects every judged
product into one catalogue:

- train: queries for training the learning-to-rank model later
- dev:   queries for tuning (fusion weights, boosts); never used for reported numbers
- test:  queries for the reported results

The catalogue is the union of all judged products, so each query's search runs against about
100k products, most of them judged for other queries. That is harder than ESCI's original task
(re-rank only the judged list) and closer to real search.
"""

from __future__ import annotations

import json
import random
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

from krank.text import clean

EXAMPLES = "shopping_queries_dataset_examples.parquet"
PRODUCTS = "shopping_queries_dataset_products.parquet"
LABELS = ("E", "S", "C", "I")


@dataclass(frozen=True)
class SubsetSpec:
    train: int = 3000
    dev: int = 500
    test: int = 1000
    seed: int = 7


def _load_judgements(raw_dir: Path) -> dict[str, dict]:
    import pyarrow.parquet as pq

    table = pq.read_table(
        raw_dir / EXAMPLES,
        columns=["query_id", "query", "product_id", "esci_label", "split"],
        filters=[("product_locale", "==", "us"), ("small_version", "==", 1)],
    )
    queries: dict[str, dict] = {}
    for row in table.to_pylist():
        q = queries.setdefault(str(row["query_id"]), {"query": row["query"], "split": row["split"], "labels": {}})
        q["labels"][row["product_id"]] = row["esci_label"]
    return queries


def _sample(queries: dict[str, dict], spec: SubsetSpec) -> dict[str, str]:
    """Pick query ids per subset. Only queries with at least one Exact product can be scored."""
    by_split: dict[str, list[str]] = defaultdict(list)
    for qid, q in queries.items():
        if "E" in q["labels"].values():
            by_split[q["split"]].append(qid)
    rng = random.Random(spec.seed)
    train_pool, test_pool = sorted(by_split["train"]), sorted(by_split["test"])
    rng.shuffle(train_pool)
    rng.shuffle(test_pool)
    chosen = {qid: "train" for qid in train_pool[: spec.train]}
    chosen |= {qid: "dev" for qid in train_pool[spec.train: spec.train + spec.dev]}
    chosen |= {qid: "test" for qid in test_pool[: spec.test]}
    return chosen


def _load_products(raw_dir: Path, product_ids: set[str]) -> list[dict]:
    import pyarrow as pa
    import pyarrow.compute as pc
    import pyarrow.dataset as ds

    dataset = ds.dataset(raw_dir / PRODUCTS)
    table = dataset.to_table(
        columns=["product_id", "product_title", "product_description", "product_bullet_point",
                 "product_brand", "product_color"],
        filter=(pc.field("product_locale") == "us") & pc.field("product_id").isin(pa.array(sorted(product_ids))),
    )
    products = {}
    for row in table.to_pylist():
        products[row["product_id"]] = {
            "product_id": row["product_id"],
            "title": clean(row["product_title"]),
            "brand": clean(row["product_brand"]),
            "color": clean(row["product_color"]),
            "bullets": clean(row["product_bullet_point"]),
            "description": clean(row["product_description"], 2000),
        }
    return [products[pid] for pid in sorted(products)]


def build_subset(raw_dir: Path, out_dir: Path, spec: SubsetSpec = SubsetSpec()) -> dict:
    for name in (EXAMPLES, PRODUCTS):
        if not (raw_dir / name).exists():
            raise FileNotFoundError(f"{raw_dir / name} is missing: run `make data` to download ESCI")
    queries = _load_judgements(raw_dir)
    chosen = _sample(queries, spec)
    product_ids = {pid for qid in chosen for pid in queries[qid]["labels"]}
    products = _load_products(raw_dir, product_ids)
    known = {p["product_id"] for p in products}

    out_dir.mkdir(parents=True, exist_ok=True)
    label_counts = {split: dict.fromkeys(LABELS, 0) for split in ("train", "dev", "test")}
    with (out_dir / "queries.jsonl").open("w") as fq, (out_dir / "qrels.jsonl").open("w") as fr:
        for qid in sorted(chosen, key=int):
            split, q = chosen[qid], queries[qid]
            fq.write(json.dumps({"query_id": qid, "query": q["query"], "split": split}) + "\n")
            for pid, label in sorted(q["labels"].items()):
                if pid in known:
                    fr.write(json.dumps({"query_id": qid, "product_id": pid, "label": label}) + "\n")
                    label_counts[split][label] += 1
    with (out_dir / "products.jsonl").open("w") as fp:
        for p in products:
            fp.write(json.dumps(p) + "\n")

    stats = {
        "spec": spec.__dict__,
        "queries": {split: sum(1 for s in chosen.values() if s == split) for split in ("train", "dev", "test")},
        "products": len(products),
        "judgements": label_counts,
        "missing_products": len(product_ids - known),
    }
    (out_dir / "stats.json").write_text(json.dumps(stats, indent=2) + "\n")
    return stats


def load_queries(subset_dir: Path, split: str) -> list[dict]:
    with (subset_dir / "queries.jsonl").open() as f:
        return [q for q in map(json.loads, f) if q["split"] == split]


def load_qrels(subset_dir: Path) -> dict[str, dict[str, str]]:
    qrels: dict[str, dict[str, str]] = defaultdict(dict)
    with (subset_dir / "qrels.jsonl").open() as f:
        for r in map(json.loads, f):
            qrels[r["query_id"]][r["product_id"]] = r["label"]
    return dict(qrels)


def iter_products(subset_dir: Path):
    with (subset_dir / "products.jsonl").open() as f:
        yield from map(json.loads, f)
