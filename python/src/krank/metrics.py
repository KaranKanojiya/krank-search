"""Ranking metrics on graded ESCI labels.

Gains follow the KDD Cup 2022 ESCI task: Exact 1.0, Substitute 0.1, Complement 0.01, Irrelevant 0.
A retrieved product nobody judged for this query counts as 0. That undercounts a little (an
unjudged product may still be a good match), so `judged_at_10` is reported alongside.
"""

from __future__ import annotations

import math

GAINS = {"E": 1.0, "S": 0.1, "C": 0.01, "I": 0.0}


def dcg(gains: list[float]) -> float:
    return sum(g / math.log2(i + 2) for i, g in enumerate(gains))


def ndcg_at(ranked: list[str], labels: dict[str, str], k: int = 10) -> float:
    ideal = dcg(sorted((GAINS[l] for l in labels.values()), reverse=True)[:k])
    if ideal == 0:
        return 0.0
    return dcg([GAINS.get(labels.get(pid, "I"), 0.0) for pid in ranked[:k]]) / ideal


def mrr_at(ranked: list[str], labels: dict[str, str], k: int = 10) -> float:
    for i, pid in enumerate(ranked[:k]):
        if labels.get(pid) == "E":
            return 1.0 / (i + 1)
    return 0.0


def recall_at(ranked: list[str], labels: dict[str, str], k: int = 100) -> float:
    exact = {pid for pid, l in labels.items() if l == "E"}
    if not exact:
        return 0.0
    return len(exact & set(ranked[:k])) / len(exact)


def judged_at(ranked: list[str], labels: dict[str, str], k: int = 10) -> float:
    top = ranked[:k]
    return sum(pid in labels for pid in top) / len(top) if top else 0.0


def score(ranked: list[str], labels: dict[str, str]) -> dict[str, float]:
    return {
        "ndcg@10": ndcg_at(ranked, labels, 10),
        "mrr@10": mrr_at(ranked, labels, 10),
        "recall@100": recall_at(ranked, labels, 100),
        "judged@10": judged_at(ranked, labels, 10),
    }
