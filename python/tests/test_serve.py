import numpy as np
import pytest

from krank.serve import handle


class FakeEmbedder:
    model = "fake-embed"

    def queries(self, texts):
        return np.ones((len(texts), 3), dtype=np.float32)


class FakeReranker:
    model = "fake-rerank"

    def scores(self, query, texts):
        return [float(i) for i, _ in enumerate(texts)]


def test_embed_returns_one_vector_per_text():
    out = handle("/embed", {"texts": ["a", "b"]}, FakeEmbedder(), FakeReranker())
    assert out["model"] == "fake-embed" and len(out["vectors"]) == 2 and len(out["vectors"][0]) == 3


def test_rerank_returns_one_score_per_text():
    out = handle("/rerank", {"query": "q", "texts": ["a", "b", "c"]}, FakeEmbedder(), FakeReranker())
    assert out["scores"] == [0.0, 1.0, 2.0]


@pytest.mark.parametrize("path,body", [
    ("/embed", {"texts": []}),
    ("/embed", {"texts": "not a list"}),
    ("/embed", {"texts": ["x" * 301]}),
    ("/rerank", {"query": "", "texts": ["a"]}),
    ("/rerank", {"query": "q", "texts": ["a"] * 101}),
])
def test_bad_input_is_rejected(path, body):
    with pytest.raises(ValueError):
        handle(path, body, FakeEmbedder(), FakeReranker())


def test_unknown_path():
    with pytest.raises(LookupError):
        handle("/nope", {}, FakeEmbedder(), FakeReranker())


class OtherReranker:
    model = "esci"

    def scores(self, query, texts):
        return [9.0 for _ in texts]


def test_rerank_uses_the_requested_model():
    body = {"query": "q", "texts": ["a"], "model": "esci"}
    out = handle("/rerank", body, FakeEmbedder(), FakeReranker(), {"esci": OtherReranker()})
    assert out == {"model": "esci", "scores": [9.0]}


def test_unknown_rerank_model_is_rejected():
    with pytest.raises(ValueError, match="model must be one of"):
        handle("/rerank", {"query": "q", "texts": ["a"], "model": "esci"}, FakeEmbedder(), FakeReranker())


def test_understand_returns_search_text_and_exclusions():
    from krank.understand import Understanding
    out = handle("/understand", {"query": " multitool without knife "}, FakeEmbedder(), FakeReranker(),
                 understander=lambda q: Understanding("multitool", ("knife",)))
    assert out == {"search": "multitool", "exclude": ["knife"]}


def test_understand_rejects_bad_queries():
    with pytest.raises(ValueError):
        handle("/understand", {"query": "x" * 301}, FakeEmbedder(), FakeReranker(), understander=lambda q: None)
