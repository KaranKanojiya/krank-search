import numpy as np
import pytest

from krank.search import METHODS, Searcher, minmax_method, pipeline_body, rerank_method


class FakeEmbedder:
    model = "fake"

    def queries(self, texts):
        return np.ones((len(texts), 4), dtype=np.float32) / 2


def searcher():
    return Searcher(client=None, index="products", embedder=FakeEmbedder())


def test_bm25_cross_fields_uses_boosted_fields():
    body = searcher().body("nike shoes", METHODS["bm25"], size=10)
    mm = body["query"]["multi_match"]
    assert mm["type"] == "cross_fields"
    assert "title^3" in mm["fields"] and "description^0.5" in mm["fields"]
    assert body["_source"] is False


def test_vector_query_asks_hnsw_for_k_neighbours():
    body = searcher().body("nike shoes", METHODS["vector"], size=100)
    knn = body["query"]["knn"]["embedding"]
    assert knn["k"] == 100 and len(knn["vector"]) == 4
    assert knn["method_parameters"]["ef_search"] >= 100


def test_hybrid_combines_both_and_names_its_pipeline():
    method = METHODS["hybrid-rrf"]
    body = searcher().body("nike shoes", method, size=100)
    subqueries = body["query"]["hybrid"]["queries"]
    assert [next(iter(q)) for q in subqueries] == ["multi_match", "knn"]
    assert method.pipeline == "krank-rrf-60"


def test_minmax_weights_sum_to_one():
    body = pipeline_body("minmax", 0.3)
    weights = body["phase_results_processors"][0]["normalization-processor"]["combination"]["parameters"]["weights"]
    assert weights == [0.3, 0.7]
    assert minmax_method(0.3).pipeline == "krank-minmax-030"


@pytest.mark.parametrize("query,size", [("", 10), ("x" * 301, 10), ("ok", 0), ("ok", 201)])
def test_search_rejects_bad_input(query, size):
    with pytest.raises(ValueError):
        searcher().search(query, METHODS["bm25"], size=size)


class FakeReranker:
    def scores(self, query, texts):
        return [float(len(t)) for t in texts]  # longer text = "more relevant"


class FakeClient:
    def __init__(self, hits):
        self.hits, self.calls = hits, []

    def search(self, index, body, params=None):
        self.calls.append(body)
        return {"hits": {"hits": self.hits[: body["size"]]}}


def test_rerank_fetches_product_text_and_reorders_only_the_head():
    hits = [{"_id": str(i), "_score": 10.0 - i, "_source": {"title": "x" * (i + 1)}} for i in range(5)]
    client = FakeClient(hits)
    s = Searcher(client=client, index="products", embedder=FakeEmbedder(), reranker=FakeReranker())
    method = rerank_method(METHODS["bm25"], depth=3)
    ranked = s.search("shoes", method, size=5)
    assert client.calls[0]["_source"] == ["title", "brand", "color", "bullets"]
    assert [pid for pid, _ in ranked] == ["2", "1", "0", "3", "4"]
    scores = [score for _, score in ranked]
    assert scores == sorted(scores, reverse=True)


def test_rewrite_hook_runs_before_retrieval():
    client = FakeClient([])
    s = Searcher(client=client, index="products", embedder=FakeEmbedder(), rewrite=lambda t: t.upper())
    s.search("shoes", METHODS["bm25-title"], size=5)
    assert client.calls[0]["query"]["match"]["title"]["query"] == "SHOES"


def test_rerank_text_is_short():
    from krank.rerank import rerank_text
    text = rerank_text({"title": "Mug", "brand": "Acme", "color": "", "bullets": "word " * 200})
    assert text.startswith("Mug | Acme | ") and len(text) < 230


class ReverseReranker:
    def scores(self, query, texts):
        return [-float(len(t)) for t in texts]  # shorter text = "more relevant"


def test_method_picks_its_named_reranker():
    hits = [{"_id": str(i), "_score": 10.0 - i, "_source": {"title": "x" * (i + 1)}} for i in range(3)]
    s = Searcher(client=FakeClient(hits), index="products", embedder=FakeEmbedder(), reranker=FakeReranker(),
                 rerankers={"esci": ReverseReranker()})
    base = s.search("shoes", rerank_method(METHODS["bm25"], depth=3), size=3)
    esci = s.search("shoes", rerank_method(METHODS["bm25"], depth=3, reranker="esci"), size=3)
    assert [p for p, _ in base] == ["2", "1", "0"] and [p for p, _ in esci] == ["0", "1", "2"]


def test_missing_fine_tuned_reranker_says_how_to_get_it():
    s = Searcher(client=FakeClient([{"_id": "1", "_score": 1.0, "_source": {}}]), index="products",
                 embedder=FakeEmbedder(), reranker=FakeReranker())
    with pytest.raises(RuntimeError, match="train-rerank"):
        s.search("shoes", rerank_method(METHODS["bm25"], depth=1, reranker="esci"), size=1)


def test_rerank_method_names():
    assert rerank_method(METHODS["hybrid-minmax"], 10).name == "hybrid-minmax-rerank-10"
    assert rerank_method(METHODS["hybrid-minmax"], 10, "esci").name == "hybrid-minmax-rerank-esci-10"


def test_understood_exclusions_reach_both_halves_of_hybrid():
    from krank.search import Method
    from krank.understand import Understanding
    s = searcher()
    s.understander = lambda text: Understanding("multitool", ("knife",))
    body = s.body("multitool", Method("h", "hybrid", fusion="minmax", bm25_weight=0.5, understand=True), 10,
                  ("knife",))
    bm25, knn = body["query"]["hybrid"]["queries"]
    assert bm25["bool"]["must_not"] == [{"match_phrase": {"title": "knife"}}]
    assert knn["knn"]["embedding"]["filter"] == {"bool": {"must_not": [{"match_phrase": {"title": "knife"}}]}}


def test_no_exclusions_keep_the_plain_bodies():
    from krank.search import knn_query, without, bm25_query
    import numpy as np
    assert without(bm25_query("x"), ()) == bm25_query("x")
    assert "filter" not in knn_query(np.zeros(3), 5)["knn"]["embedding"]
