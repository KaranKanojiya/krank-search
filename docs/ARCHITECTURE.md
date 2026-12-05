# Architecture

[Docs index](README.md) · [Project README](../README.md) · [Concepts](CONCEPTS.md)

**On this page:** [Components](#components) · [Data](#data) · [The index](#the-index) · [Search methods](#search-methods) · [Reranking](#reranking) · [Search API and MCP](#search-api-and-mcp) · [Evaluation](#evaluation) · [CI eval gate](#ci-eval-gate) · [Code map](#code-map) · [Design decisions](#design-decisions)

## Components

```mermaid
flowchart LR
    ui["Web UI<br/>React + TypeScript"] -->|"GET /api/search"| api
    ai["AI assistant<br/>(MCP client)"] -->|"MCP: search_products"| api
    subgraph java["Search API: Java 21, Spring Boot 3.5"]
        api["SearchController<br/>validation, labels, NDCG"] --> svc["SearchService<br/>QueryBuilder, rerank"]
    end
    svc -->|"embed query, rerank pairs"| models["Model server: Python<br/>bge-small-en-v1.5<br/>ms-marco-MiniLM-L-6-v2"]
    svc -->|"hybrid query + search pipeline"| os[("OpenSearch 3.10<br/>BM25 + HNSW<br/>85,369 products")]
    cli["krank CLI: Python<br/>subset, index, eval, tune, gate"] --> os
    cli --> models
    cli --> evals[("evals/<br/>results, baseline")]
    ci["GitHub Actions"] -->|"make gate"| evals
```

| Component | Tech | Port | Role |
|---|---|---|---|
| OpenSearch | 3.10 with k-NN and neural-search plugins, single node, security plugin off | 9200 (127.0.0.1) | BM25, HNSW vectors, hybrid query, search pipelines |
| `krank` CLI | Python 3.12, opensearch-py, fastembed (ONNX), pyarrow | | builds the subset, embeds and indexes, runs methods, evaluates, tunes, gates |
| Model server | Python stdlib `http.server` + fastembed | 8001 (127.0.0.1) | query embeddings and cross-encoder scores for the Java API |
| Search API | Java 21, Spring Boot 3.5, Spring AI 1.1 MCP server | 8080 (127.0.0.1) | REST, MCP (Streamable HTTP), serves the UI and eval results |
| Web UI | React 19, TypeScript, Vite | served by the API | search, compare, evals |

## Data

Amazon's **Shopping Queries Dataset (ESCI)**, Apache-2.0. `make subset` (`data.py`):

- keeps the US English queries of the "small version" (the curated, harder half);
- samples **3,000 train / 500 dev / 1,000 test** queries with seed 7, only queries with at least one Exact product;
- collects every product judged for any of them: **85,369 products**, about 20 judgements per query;
- cleans HTML from bullets and descriptions and shortens descriptions.

Every query searches the **whole** catalogue, not just its own judged products, so results include products nobody judged for that query. They count as irrelevant (the `judged@10` column shows how often that happens: about 55% of the top 10 is judged).

## The index

`index.py` creates one index, `products`:

| Field | Type | Notes |
|---|---|---|
| `title`, `bullets`, `description` | `text` with a custom `product_text` analyzer | standard tokenizer, lowercase, ASCII folding, English possessive, English stopwords, **light** English stemmer (KStem: `boots` → `boot`, fewer wrong merges than Porter) |
| `brand`, `color` | `text` (standard analyzer, no stemming: brand names stay intact) + `keyword` sub-field | the keyword sub-fields are there for future filters |
| `product_id` | `keyword` | |
| `embedding` | `knn_vector`, 384 dimensions | HNSW (Lucene engine), m=16, ef_construction=128, cosine |

Products are embedded once with `BAAI/bge-small-en-v1.5` from title, brand, colour, the first 400 characters of bullets and 200 of description (`text.embedding_text`), cached in `data/embeddings/`, bulk-loaded, then force-merged to one segment so the HNSW graph is built once.

## Search methods

All in `search.py`, mirrored for the API in `QueryBuilder.java`:

| Method | Request |
|---|---|
| `bm25-title` | `match` on title |
| `bm25-best-fields` | `multi_match` best_fields, tie_breaker 0.3, boosted fields |
| `bm25` | `multi_match` **cross_fields** with boosts title 3, brand 2, colour 1, bullets 1, description 0.5 (a query word can match in any field) |
| `vector` | `knn` on `embedding`, k = size, ef_search ≥ 100 |
| `hybrid-rrf` | `hybrid` query (bm25 + knn), search pipeline with `score-ranker-processor`, RRF, rank constant 60 |
| `hybrid-minmax` | same query, `normalization-processor`: min-max per sub-query, weighted arithmetic mean, **BM25 weight 0.5** (dev sweep) |
| `hybrid-minmax-rerank` | `hybrid-minmax`, then the cross-encoder reorders the **top 10** (dev sweep) |

Search pipelines are created on first use (`PUT /_search/pipeline/krank-minmax-050`) by both the CLI and the API, with identical bodies.

## Reranking

`rerank.py`: `Xenova/ms-marco-MiniLM-L-6-v2` through fastembed's `TextCrossEncoder` (ONNX, CPU). The first-stage request also returns `title`, `brand`, `color`, `bullets`; each product becomes a short text (title | brand | colour | first ~200 characters of bullets) and is scored together with the query. The top N are sorted by that score; results below N keep their order, with scores placed below the reranked ones.

Depth was swept on dev: 10 → 0.5132, 20 → 0.5119, 50 → 0.5092, 100 → 0.5104 NDCG@10, at 86, 168, 386 and 712 ms p50. Deeper is slower **and** no better: the model is good at picking the best of a strong shortlist, but further down it promotes products that repeat the query's words (accessories, cases).

## Search API and MCP

`api/` (package `dev.krank.api`):

| Class | Role |
|---|---|
| `SearchController` | `GET /api/search`: input validation, maps errors to 400 / 502, annotates results with labels |
| `SearchService` | rewrite hook → embed (model server) → OpenSearch request (`QueryBuilder`) → optional rerank (model server) |
| `QueryBuilder` | request bodies and pipeline body, the same as `search.py` |
| `ModelClient` | calls the model server; bodies are serialised to bytes so they carry `Content-Length` |
| `Judgements` | loads `data/subset` queries and labels at startup (4,500 queries); adds E/S/C/I and per-query NDCG@10 to labelled queries; never used for ranking |
| `EvalsController` | `GET /api/evals`: the committed result files, by fixed name |
| `SearchTools` + `McpConfig` | MCP tool `search_products(query, size)`, using hybrid + rerank, returned as a numbered text list |
| `KrankProperties` | settings; refuses plain HTTP to anything but localhost |

MCP uses Spring AI's WebMVC server with the **Streamable HTTP** transport at `/mcp`. The UI is the built `web/dist`, served as static files.

The API calls a Python model server instead of running the models in the JVM: the same ONNX models and preprocessing as the evaluation, so the API ranks exactly like the measured system, and only one copy of each model is loaded.

## Evaluation

`evaluate.py` runs each method over a split: batch-embeds all queries first (so latency is the search only), searches each query for the top 100, and scores with `metrics.py`:

- gains E 1.0, S 0.1, C 0.01, I 0 (the KDD Cup 2022 ESCI weights); unjudged = 0;
- NDCG@10, MRR@10 (first Exact), recall@100 (of Exact products), judged@10;
- p50 / p95 latency, sequential, on the laptop;
- NDCG@10 per query type (`querytypes.py`: length, contains a number, names a brand from its Exact products, negation);
- the queries where BM25 and vector disagree most.

Results are written to `evals/results/{test,dev-fusion,dev-rerank}.json` and rendered by `report.py` into `evals/RESULTS.md`.

## CI eval gate

The full evaluation needs the 1.2 GB dataset, an embedded index and minutes of CPU: too much for every pull request. So CI checks the **committed** results instead (`gate.py`):

1. **Fresh**: `test.json` carries a fingerprint (SHA-256 of `search.py`, `rerank.py`, `text.py`, `embed.py`, `index.py`, `metrics.py`, `data.py`). If ranking code changed but `make eval` wasn't re-run, the fingerprint differs and the build fails.
2. **No regression**: every method in `evals/baseline.json` must be present with NDCG@10 no lower than its baseline minus 0.005.

The workflow (`.github/workflows/ci.yml`) has three jobs: Python (unit tests + gate), API (`mvn verify`), web (type check + build).

## Code map

```text
python/src/krank/
  config.py      settings from KR_* variables; local-only HTTP check
  data.py        ESCI → subset (queries, qrels, products, stats)
  text.py        HTML cleaning, embedding text
  embed.py       fastembed bi-encoder, query prefix, on-disk vector cache
  index.py       mapping, analyzer, bulk load, force merge
  search.py      methods, request bodies, pipelines, Searcher (rewrite hook, rerank)
  rerank.py      cross-encoder and rerank text
  metrics.py     NDCG, MRR, recall, judged
  querytypes.py  query type tags
  evaluate.py    runs methods over a split
  report.py      evals/RESULTS.md
  gate.py        CI eval gate
  serve.py       model server for the API
  cli.py         `krank` command
api/src/main/java/dev/krank/api/   Spring Boot API (see the table above)
web/src/                           App, Search, Compare, Evals, Results, About, api.ts
```

## Design decisions

| Decision | Why |
|---|---|
| Real public relevance labels instead of a synthetic catalogue | numbers mean something only against human judgements; ESCI is the standard public benchmark for product search |
| Tune on dev, report on test | weights chosen on the test set flatter the result; this keeps the reported numbers honest |
| Hybrid in OpenSearch (one request, a search pipeline) rather than two requests fused in the app | one round trip, and the fusion is configuration, not code |
| Min-max over RRF | measured: 0.4906 vs 0.4778 NDCG@10 on test; RRF throws away score gaps, which matter when one method is confident |
| Rerank only the top 10 | measured on dev: deeper was slower and not better with this model |
| Off-the-shelf cross-encoder, not fine-tuned | phase 4 shows the pipeline and the measurement; fine-tuning on the 3,000 training queries is the next step and should beat it |
| Python model server for the Java API | identical models and preprocessing to the evaluation, so the API ranks exactly as measured; no ONNX runtime or model copy in the JVM |
| CI checks committed results, not a live run | the dataset and index don't fit a CI runner; the fingerprint makes "forgot to re-measure" a failing build |
| Labels in the UI | makes "is this result right?" visible to anyone, not just to the metrics |
| Rewrite hook left as identity | query understanding (phase 3) can be added and measured as one more method, without touching the API or UI |
