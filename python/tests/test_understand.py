import json

import pytest

from krank.understand import Understander, Understanding, needs_llm, verify


def test_only_negation_queries_need_the_llm():
    assert needs_llm("multitool without knife") and needs_llm("shoes not black")
    assert not needs_llm("casio w217") and not needs_llm("nothing bundt cakes")


def test_good_answer_is_accepted():
    u = verify("mens bathing suits without mesh liner", {"search": "mens bathing suits", "exclude": ["mesh liner"]})
    assert u == Understanding("mens bathing suits", ("mesh liner",)) and u.changed


def test_negation_words_are_stripped_from_exclusions():
    u = verify("notebooks without lines", {"search": "notebooks", "exclude": ["without lines"]})
    assert u == Understanding("notebooks", ("lines",))


@pytest.mark.parametrize("answer", [
    {"search": "mens swim trunks", "exclude": ["mesh liner"]},        # added a word
    {"search": "mens bathing suits", "exclude": ["cotton"]},          # excluded something not in the query
    {"search": "mens bathing suits", "exclude": []},                  # nothing excluded: nothing to do
    {"search": "", "exclude": ["mesh liner"]},                        # nothing left to search
    {"search": "mens bathing suits", "exclude": "mesh liner"},        # wrong type
    "not even an object",
])
def test_bad_answers_leave_the_query_unchanged(answer):
    query = "mens bathing suits without mesh liner"
    assert verify(query, answer) == Understanding(query)


def test_cache_replays_without_the_llm(tmp_path):
    cache = tmp_path / "understand.jsonl"
    u = Understander(cache)
    cache.write_text(json.dumps({"version": u.version, "query": "multitool without knife",
                                 "answer": {"search": "multitool", "exclude": ["knife"]}}) + "\n")
    offline = Understander(cache, offline=True)
    assert offline("multitool without knife") == Understanding("multitool", ("knife",))
    assert offline("shoes without laces") == Understanding("shoes without laces")  # miss: unchanged
    assert offline("casio w217") == Understanding("casio w217")


def test_cache_from_another_prompt_or_model_is_ignored(tmp_path):
    cache = tmp_path / "understand.jsonl"
    cache.write_text(json.dumps({"version": "old", "query": "multitool without knife",
                                 "answer": {"search": "multitool", "exclude": ["knife"]}}) + "\n")
    assert Understander(cache, offline=True)("multitool without knife") == Understanding("multitool without knife")
