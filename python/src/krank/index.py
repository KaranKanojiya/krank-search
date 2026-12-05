"""The OpenSearch index: mapping, analyzers, HNSW vector field and bulk loading."""

from __future__ import annotations

import time

from opensearchpy import OpenSearch, helpers

from krank.config import Settings
from krank.data import iter_products
from krank.embed import Embedder, cached_document_vectors
from krank.text import embedding_text

# HNSW graph settings: m = links per node (memory vs recall), ef_construction = candidates kept
# while building (build time vs graph quality). These are common defaults for ~100k vectors.
HNSW = {"m": 16, "ef_construction": 128}


def client(s: Settings) -> OpenSearch:
    return OpenSearch(hosts=[s.opensearch_url], timeout=120, http_compress=True)


def mapping(dimensions: int) -> dict:
    return {
        "settings": {
            "index": {"number_of_shards": 1, "number_of_replicas": 0, "knn": True},
            "analysis": {
                "filter": {
                    "english_possessive": {"type": "stemmer", "language": "possessive_english"},
                    "english_stop": {"type": "stop", "stopwords": "_english_"},
                    # light_english (KStem) stems less aggressively than Porter: "boots" -> "boot",
                    # but "running" stays apart from "run" less often, which suits product titles
                    "english_stemmer": {"type": "stemmer", "language": "light_english"},
                },
                "analyzer": {
                    "product_text": {
                        "type": "custom",
                        "tokenizer": "standard",
                        "filter": ["lowercase", "asciifolding", "english_possessive", "english_stop",
                                   "english_stemmer"],
                    }
                },
            },
        },
        "mappings": {
            "properties": {
                "product_id": {"type": "keyword"},
                "title": {"type": "text", "analyzer": "product_text"},
                "brand": {"type": "text", "fields": {"keyword": {"type": "keyword", "ignore_above": 256}}},
                "color": {"type": "text", "fields": {"keyword": {"type": "keyword", "ignore_above": 256}}},
                "bullets": {"type": "text", "analyzer": "product_text"},
                "description": {"type": "text", "analyzer": "product_text"},
                "embedding": {
                    "type": "knn_vector",
                    "dimension": dimensions,
                    "method": {"name": "hnsw", "space_type": "cosinesimil", "engine": "lucene",
                               "parameters": HNSW},
                },
            }
        },
    }


def build(s: Settings, recreate: bool = False, log=print) -> dict:
    os_client = client(s)
    if os_client.indices.exists(index=s.index):
        if not recreate:
            count = os_client.count(index=s.index)["count"]
            log(f"index {s.index!r} already exists with {count} products (use --recreate to rebuild)")
            return {"products": count, "rebuilt": False}
        os_client.indices.delete(index=s.index)

    products = list(iter_products(s.subset_dir))
    if not products:
        raise RuntimeError("no products: run `make subset` first")
    ids = [p["product_id"] for p in products]
    embedder = Embedder(s.embed_model)
    vectors = cached_document_vectors(embedder, ids, [embedding_text(p) for p in products],
                                      s.data_dir / "embeddings", log=log)

    os_client.indices.create(index=s.index, body=mapping(int(vectors.shape[1])))
    start = time.perf_counter()

    def actions():
        for p, v in zip(products, vectors):
            yield {"_index": s.index, "_id": p["product_id"],
                   "_source": {**p, "embedding": v.round(6).tolist()}}

    ok, errors = helpers.bulk(os_client, actions(), chunk_size=500, request_timeout=300, raise_on_error=False)
    if errors:
        raise RuntimeError(f"{len(errors)} products failed to index, first: {errors[0]}")
    os_client.indices.refresh(index=s.index)
    loaded = time.perf_counter() - start
    log(f"indexed {ok} products in {loaded:.0f} s; merging segments so the HNSW graph is built once")
    os_client.indices.forcemerge(index=s.index, max_num_segments=1, request_timeout=1800)
    return {"products": ok, "rebuilt": True, "index_seconds": round(loaded, 1),
            "total_seconds": round(time.perf_counter() - start, 1)}
