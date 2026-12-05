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
