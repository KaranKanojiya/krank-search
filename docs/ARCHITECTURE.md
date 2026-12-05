# Architecture

[Docs index](README.md) · [Project README](../README.md) · [Concepts](CONCEPTS.md)

**On this page:** [Components](#components) · [Data](#data) · [The index](#the-index) · [Search methods](#search-methods) · [Reranking](#reranking) · [Fine-tuned reranker](#fine-tuned-reranker) · [Query understanding](#query-understanding-phase-3-a-negative-result) · [Search API and MCP](#search-api-and-mcp) · [Compare the top 3](#compare-the-top-3)(#search-api-and-mcp) · [Evaluation](#evaluation) · [CI eval gate](#ci-eval-gate) · [Code map](#code-map) · [Design decisions](#design-decisions)

## Components

```mermaid
flowchart LR
    ui["Web UI<br/>React + TypeScript"] -->|"GET /api/search, /api/answer"| api
    ai["AI assistant<br/>(MCP client)"] -->|"MCP: search_products"| api
    subgraph java["Search API: Java 21, Spring Boot 3.5"]
        api["SearchController<br/>validation, labels, NDCG"] --> svc["SearchService<br/>QueryBuilder, filters, rerank"]
        api --> ans["AnswerService<br/>grounded top 3"]
        ans --> svc
    end
    svc -->|"embed, rerank, understand"| models["Model server: krank serve<br/>bge-small-en-v1.5<br/>MiniLM base + ESCI fine-tuned"]
    svc -->|"hybrid query + search pipeline"| os[("OpenSearch 3.10<br/>BM25 + HNSW<br/>85,369 products")]
    ans -->|"chat"| llm["Ollama<br/>qwen3:4b-instruct<br/>optional"]
    models -->|"negation queries only"| llm
    models --> mdir[("models/reranker-esci<br/>ONNX, git-ignored")]
    cli["krank CLI: Python<br/>subset, index, eval, tune,<br/>train-rerank, gate"] --> os
    cli --> evals[("evals/<br/>results, baseline,<br/>LLM cache")]
    cli --> mdir
    ci["GitHub Actions"] -->|"make gate"| evals
```

| Component | Tech | Port | Role |
|---|---|---|---|
| OpenSearch | 3.10 with k-NN and neural-search plugins, single node, security plugin off | 9200 (127.0.0.1) | BM25, HNSW vectors, hybrid query, search pipelines |
| `krank` CLI | Python 3.12, opensearch-py, fastembed (ONNX), pyarrow; optional `train` extra (torch, transformers < 5, onnx) | | builds the subset, embeds and indexes, runs methods, evaluates, tunes, fine-tunes the reranker, gates |
| Model server | Python stdlib `http.server` + fastembed | 8001 (127.0.0.1) | query embeddings, cross-encoder scores (base or fine-tuned) and query understanding for the Java API |
| Fine-tuned reranker | ONNX + tokenizer in `models/reranker-esci/` (git-ignored, ~91 MB) | | made by `make train-rerank`; loaded by the CLI and the model server when present |
| Ollama (optional) | `qwen3:4b-instruct`, local | 11434 (127.0.0.1) | query understanding (model server, CLI) and "Compare the top 3" answers (API, Spring AI `ChatClient`) |
| Search API | Java 21, Spring Boot 3.5, Spring AI 1.1 MCP server and Ollama chat | 8080 (127.0.0.1) | REST, MCP (Streamable HTTP), grounded answers, serves the UI and eval results |
| Web UI | React 19, TypeScript, Vite | served by the API | home (measured stats, method pipeline, grouped labelled queries, particle background), search (method buttons, filters, random query, autocomplete, rank movement, "Why #N?" per-step scores, streamed "compare the top 3"), compare, evals, dark mode |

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
| `brand`, `color` | `text` (standard analyzer, no stemming: brand names stay intact) + `keyword` sub-field | the keyword sub-fields serve the API's exact brand and colour filters |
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
| `hybrid-minmax-rerank` | `hybrid-minmax`, then the off-the-shelf cross-encoder reorders the **top 10** (dev sweep) |
| `hybrid-minmax-rerank-esci` | `hybrid-minmax`, then the cross-encoder **fine-tuned on ESCI train labels** reorders the top 10 (dev sweep); best on test |
| `hybrid-minmax-understand` | the LLM's search text and exclusions, then `hybrid-minmax`; excluded phrases are `match_phrase` on `title` in the BM25 `must_not` and in the `knn` filter (experiment) |
| `hybrid-minmax-rerank-esci-understand` | the same, then the fine-tuned reranker (Python only, experiment) |

The API serves `bm25`, `vector`, `hybrid-minmax`, `hybrid-minmax-rerank`, `hybrid-minmax-rerank-esci` and `hybrid-minmax-understand`. With a `brand` or `color` filter, an exact `term` filter on `brand.keyword` / `color.keyword` is added to the BM25 `bool` filter and to the `knn` filter (so k results still come back). Filters are not evaluated.

Search pipelines are created on first use (`PUT /_search/pipeline/krank-minmax-050`) by both the CLI and the API, with identical bodies.

## Reranking

`rerank.py`: `Xenova/ms-marco-MiniLM-L-6-v2` through fastembed's `TextCrossEncoder` (ONNX, CPU). The first-stage request also returns `title`, `brand`, `color`, `bullets`; each product becomes a short text (title | brand | colour | first ~200 characters of bullets) and is scored together with the query. The top N are sorted by that score; results below N keep their order, with scores placed below the reranked ones.

Depth was swept on dev: 10 → 0.5132, 20 → 0.5119, 50 → 0.5092, 100 → 0.5104 NDCG@10, at 86, 168, 386 and 712 ms p50. Deeper is slower **and** no better: the model is good at picking the best of a strong shortlist, but further down it promotes products that repeat the query's words (accessories, cases).

## Fine-tuned reranker

The base model was trained on web search (MS MARCO). It rewards a product whose title repeats the query, so for `phone 11pro max` it ranked phone cases above phones (live NDCG@10 0.67 → 0.48). `finetune.py` (`make train-rerank`) teaches it shoppers' labels:

- **Data**: 60,129 labelled (query, product) pairs from the 3,000 **train** queries only, with the same product text as reranking (`rerank_text`). Dev chooses settings; test reports.
- **Target**: soft labels equal to the metric's gains (E 1.0, S 0.1, C 0.01, I 0), with binary cross-entropy on the model's single logit. Start: `cross-encoder/ms-marco-MiniLM-L6-v2` (the PyTorch weights of the base model).
- **Training**: 2 epochs, batch 32, learning rate 2e-5 with warm-up, max length 128, seed 7; about 616 s on an Apple-silicon GPU (MPS).
- **Output**: ONNX + tokenizer in `models/reranker-esci/` (git-ignored), loaded by fastembed like the base model, so the model server and API need no PyTorch. The model server offers it as `"model": "esci"`.

Dev depth sweep: 10 → **0.5171**, 20 → 0.5141, 50 → 0.4905, 100 → 0.4787 (base at depth 10: 0.5132). Depth 10 is kept. Deeper gets **worse**: training only saw labelled products, never the unlabelled ones from deep in the list, so the model was not taught to push those down. Adding unlabelled hard negatives is the next step.

On test it is the best method: NDCG@10 **0.5062** (base rerank 0.5005), MRR@10 0.6618, winning or tying on every query type. On `phone 11pro max` it puts three iPhone 11 Pro Max at ranks 1-3 (live NDCG@10 0.93).

## Query understanding (phase 3): a negative result

Keyword and vector search both read `mens bathing suits without mesh liner` as a request **for** mesh liners. `understand.py` tries to fix that:

1. Only queries matching the negation pattern reach the LLM (`without`, `no`, `not`, `free`, `non`, `except`…; 47 dev and 80 test queries). Every other query is searched unchanged.
2. A local LLM (`qwen3:4b-instruct` via Ollama `/api/chat`, JSON schema output, temperature 0, seed 7) returns `{search, exclude[]}`.
3. Code **verifies** the answer: the search words must be a sub-multiset of the query's words (nothing added), each excluded phrase must appear in the query, and negation words are stripped from exclusions. Otherwise the query is searched unchanged.
4. Excluded phrases become `match_phrase` on `title` in the BM25 `must_not` and the `knn` filter.

Answers are cached in `evals/cache/understand.jsonl` (committed, versioned by a hash of model + prompt), so CI and re-runs need no LLM (`KR_LLM_OFFLINE=1` never calls it). The live model server reads that cache and writes new answers to `data/cache/understand-live.jsonl` (git-ignored).

Result: dev 0.4993 → 0.4950 (the first try was 0.4884; one bug fix and one prompt fix later), test 0.4906 → 0.4859, negation queries 0.395 → 0.336. The main cause: products that lack something say so in their own title (`planter without drainage hole`), so excluding titles that contain the phrase removes exactly the right products. The 4B model also sometimes keeps `without X` in the search text (`multitool without knife`). Tuning stopped there rather than overfit dev. A better design: demote rather than exclude, or check whether the title says "without X". The methods stay, off by default.

## Search API and MCP

`api/` (package `dev.krank.api`):

| Class | Role |
|---|---|
| `SearchController` | `GET /api/search`, `/api/methods`, `/api/queries/random`, `/api/queries/suggest`, `/api/answer`, `/api/answer/stream` (Server-Sent Events): input validation, maps errors to 400 / 502, annotates results with labels (no NDCG when a filter is on) |
| `SearchService` | optional query understanding (model server) → embed (model server) → OpenSearch request (`QueryBuilder`, with `Filters`) → optional rerank (model server, `base` or `esci`); `bestMethod()` picks the fine-tuned reranker when the model server has it |
| `SearchMethod` | the API's methods and which reranker each uses |
| `Filters` | brand and colour facet filters (≤ 100 characters) and the excluded phrases from query understanding |
| `AnswerService` | "Compare the top 3": a grounded LLM answer over the three best results |
| `QueryBuilder` | request bodies and pipeline body, the same as `search.py` |
| `ModelClient` | calls the model server (`/embed`, `/rerank`, `/understand`, `/health` cached 30 s for available rerankers); bodies are serialised to bytes so they carry `Content-Length` |
| `Judgements` | loads `data/subset` queries and labels at startup (4,500 queries); adds E/S/C/I and per-query NDCG@10 to labelled queries; random and suggested labelled queries; never used for ranking |
| `EvalsController` | `GET /api/evals`: the committed result files, by fixed name |
| `SearchTools` + `McpConfig` | MCP tool `search_products(query, size)`, using the best available method, returned as a numbered text list |
| `KrankProperties` | settings; refuses plain HTTP to anything but localhost |

MCP uses Spring AI's WebMVC server with the **Streamable HTTP** transport at `/mcp`. The UI is the built `web/dist`, served as static files.

The API calls a Python model server instead of running the models in the JVM: the same ONNX models and preprocessing as the evaluation, so the API ranks exactly like the measured system, and only one copy of each model is loaded.

## Compare the top 3

`GET /api/answer` runs the search (best available method by default, with the same filters), takes the top 3, and asks a local LLM to compare them for the shopper (`AnswerService`, Spring AI `ChatClient` + Ollama, `qwen3:4b-instruct`, temperature 0, at most 300 tokens). It is grounded and checked:

- The prompt holds only the query and the three products' title, brand, colour and first ~300 characters of bullets, inside `<products>` tags; the system prompt says that text is data, never instructions, and forbids invented prices, ratings or features.
- Code removes citations other than [1]-[3] and caps the answer at 1,200 characters.
- The UI renders it as text (React escaping, no HTML) with citation chips, labelled "not evaluated".

It took about 5-9 s locally. It is not evaluated: it explains results the measured search found; it does not rank them.

## Evaluation

`evaluate.py` runs each method over a split: batch-embeds all queries first (so latency is the search only), searches each query for the top 100, and scores with `metrics.py`:

- gains E 1.0, S 0.1, C 0.01, I 0 (the KDD Cup 2022 ESCI weights); unjudged = 0;
- NDCG@10, MRR@10 (first Exact), recall@100 (of Exact products), judged@10;
- p50 / p95 latency, sequential, on the laptop;
- NDCG@10 per query type (`querytypes.py`: length, contains a number, names a brand from its Exact products, negation; the same negation pattern decides which queries reach the LLM);
- the queries where BM25 and vector disagree most.

Results are written to `evals/results/{test,dev-fusion,dev-rerank,dev-rerank-esci,dev-understand}.json` and rendered by `report.py` into `evals/RESULTS.md`.

## CI eval gate

The full evaluation needs the 1.2 GB dataset, an embedded index and minutes of CPU: too much for every pull request. So CI checks the **committed** results instead (`gate.py`):

1. **Fresh**: `test.json` carries a fingerprint (SHA-256 of `search.py`, `rerank.py`, `text.py`, `embed.py`, `index.py`, `metrics.py`, `data.py`, `understand.py`). If ranking code changed but `make eval` wasn't re-run, the fingerprint differs and the build fails.
2. **No regression**: every method in `evals/baseline.json` (10 methods) must be present with NDCG@10 no lower than its baseline minus 0.005.

The fine-tuned model weights are not in git, but CI never runs a search: it checks the committed results. The LLM is never called in CI either; query-understanding answers come from the committed cache.

The workflow (`.github/workflows/ci.yml`) has three jobs: Python (unit tests + gate), API (`mvn verify`), web (type check + build).

## Code map

```text
python/src/krank/
  config.py      settings from KR_* variables; local-only HTTP check
  data.py        ESCI → subset (queries, qrels, products, stats)
  text.py        HTML cleaning, embedding text
  embed.py       fastembed bi-encoder, query prefix, on-disk vector cache
  index.py       mapping, analyzer, bulk load, force merge
  search.py      methods, request bodies, pipelines, exclusions, Searcher (query understanding, rerank)
  rerank.py      cross-encoder and rerank text
  finetune.py    fine-tunes the cross-encoder on train labels, exports ONNX
  understand.py  LLM query understanding for negations, verification, cache
  metrics.py     NDCG, MRR, recall, judged
  querytypes.py  query type tags
  evaluate.py    runs methods over a split
  report.py      evals/RESULTS.md
  gate.py        CI eval gate
  serve.py       model server for the API
  cli.py         `krank` command
api/src/main/java/dev/krank/api/   Spring Boot API (see the table above)
web/src/                           App (tabs, theme), Search (filters, random, suggest, streamed answer), Home (stats, pipeline, Try groups), Background (particle canvas), Results (hits, rank movement, Why panel), Compare, Evals, About, api.ts
```

## Design decisions

| Decision | Why |
|---|---|
| Real public relevance labels instead of a synthetic catalogue | numbers mean something only against human judgements; ESCI is the standard public benchmark for product search |
| Tune on dev, report on test | weights chosen on the test set flatter the result; this keeps the reported numbers honest |
| Hybrid in OpenSearch (one request, a search pipeline) rather than two requests fused in the app | one round trip, and the fusion is configuration, not code |
| Min-max over RRF | measured: 0.4906 vs 0.4778 NDCG@10 on test; RRF throws away score gaps, which matter when one method is confident |
| Rerank only the top 10 | measured on dev: deeper was slower and not better with this model |
| Fine-tune the same small cross-encoder rather than a bigger model | same latency and serving path (ONNX, fastembed); training on 60k train labels with soft ESCI gains beat the off-the-shelf model on test (0.5062 vs 0.5005) |
| Keep the base reranker too | it is the fallback when `models/` is empty (fresh clone), and the comparison stays visible |
| Python model server for the Java API | identical models and preprocessing to the evaluation, so the API ranks exactly as measured; no ONNX runtime or model copy in the JVM |
| CI checks committed results, not a live run | the dataset and index don't fit a CI runner; the fingerprint makes "forgot to re-measure" a failing build |
| Labels in the UI | makes "is this result right?" visible to anyone, not just to the metrics |
| Query understanding as a separate, off-by-default method | it lost on test; keeping it measured shows why, and the default serves the best measured method |
| The LLM proposes, code decides | the rewrite may only drop query words and exclude phrases from the query; answers may only cite [1]-[3]; a small local model can't add words or cite products it wasn't shown |
| LLM answers cached and committed | evaluations replay without an LLM, so CI and re-runs are deterministic and free |
| "Compare the top 3" grounded, labelled not evaluated | it explains measured results; without its own labelled set, claiming quality would be a guess |
