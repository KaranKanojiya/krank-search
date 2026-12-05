from krank.gate import baseline_from, check, fingerprint


def results(ndcg, fp="abc"):
    return {"split": "test", "code_fingerprint": fp, "methods": {"bm25": {"ndcg@10": ndcg}}}


def test_passes_when_fresh_and_not_worse():
    assert check(results(0.45), baseline_from(results(0.45)), "abc") == []


def test_small_drop_within_tolerance_passes():
    assert check(results(0.447), baseline_from(results(0.45)), "abc") == []


def test_regression_fails():
    problems = check(results(0.40), baseline_from(results(0.45)), "abc")
    assert len(problems) == 1 and "below baseline" in problems[0]


def test_stale_results_fail():
    problems = check(results(0.45, fp="old"), baseline_from(results(0.45)), "new")
    assert len(problems) == 1 and "stale" in problems[0]


def test_missing_method_fails():
    baseline = {"ndcg@10": {"bm25": 0.45, "vector": 0.45}}
    assert any("vector: missing" in p for p in check(results(0.45), baseline, "abc"))


def test_fingerprint_is_stable():
    assert fingerprint() == fingerprint() and len(fingerprint()) == 16
