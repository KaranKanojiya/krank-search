import math

import pytest

from krank import metrics


LABELS = {"a": "E", "b": "S", "c": "C", "d": "I", "e": "E"}


def test_perfect_ranking_scores_one():
    assert metrics.ndcg_at(["a", "e", "b", "c", "d"], LABELS) == pytest.approx(1.0)


def test_unjudged_results_count_as_irrelevant():
    ranked = ["x", "a", "e"]
    expected = (1 / math.log2(3) + 1 / math.log2(4)) / (1 + 1 / math.log2(3) + 0.1 / math.log2(4) + 0.01 / math.log2(5))
    assert metrics.ndcg_at(ranked, LABELS) == pytest.approx(expected)


def test_graded_gains_rank_substitute_above_complement():
    better = metrics.ndcg_at(["b", "c"], LABELS)
    worse = metrics.ndcg_at(["c", "b"], LABELS)
    assert better > worse


def test_mrr_uses_first_exact_only():
    assert metrics.mrr_at(["b", "c", "a"], LABELS) == pytest.approx(1 / 3)
    assert metrics.mrr_at(["b", "c", "d"], LABELS) == 0.0


def test_recall_counts_exact_products():
    assert metrics.recall_at(["a", "b"], LABELS, k=100) == pytest.approx(0.5)


def test_judged_at_10():
    assert metrics.judged_at(["a", "x", "y", "b"], LABELS, k=10) == pytest.approx(0.5)


def test_query_without_relevant_products_scores_zero():
    assert metrics.ndcg_at(["d"], {"d": "I"}) == 0.0
