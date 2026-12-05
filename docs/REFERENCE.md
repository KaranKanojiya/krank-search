# Reference

[Docs index](README.md) · [Project README](../README.md) · [Setup](SETUP.md)

**On this page:** [Make targets](#make-targets) · [CLI](#cli) · [Ports](#ports) · [Search API](#search-api) · [MCP tool](#mcp-tool) · [Model server](#model-server) · [Methods](#methods) · [Environment variables](#environment-variables) · [Files](#files)

## Make targets

| Target | What it does |
|---|---|
| `make setup` | create `python/.venv` (Python 3.12) and install `krank` with dev dependencies |
| `make test` | Python unit tests (no OpenSearch or data) |
| `make api-test` | Java unit tests |
| `make web` | install and build the UI into `web/dist` |
| `make up` / `make down` | start / stop OpenSearch (the index volume is kept) |
| `make data` | download ESCI (1.2 GB, once) |
| `make subset` | build `data/subset` |
| `make index` | embed (cached) and load the index; `REBUILD=1` recreates it |
| `make search Q="…" M=<method>` | search from the terminal |
| `make tune` | dev: hybrid BM25 weight sweep → `evals/results/dev-fusion.json` |
| `make tune-rerank` | dev: rerank depth sweep → `evals/results/dev-rerank.json` |
| `make train-rerank` | fine-tune the cross-encoder on the **train** labels into `models/reranker-esci/` (`krank train-rerank`), then its dev depth sweep (`krank tune rerank-esci` → `evals/results/dev-rerank-esci.json`); needs `pip install -e 'python[train]'` |
| `make tune-understand` | dev: LLM query understanding → `evals/results/dev-understand.json` (needs Ollama for queries not yet in `evals/cache/understand.jsonl`) |
| `make eval` | test: every method → `evals/results/test.json`, `evals/RESULTS.md` |
| `make gate` | CI eval gate; `UPDATE=1` writes the current test results to `evals/baseline.json` first |
| `make serve` | model server on 127.0.0.1:8001 |
| `make api` | search API, web UI and MCP on 127.0.0.1:8080 |
| `make screenshots` | regenerate `docs/images` from the running UI (needs Chrome; Ollama for `search-answer.png`) |

## CLI

`python/.venv/bin/krank <command>`:

| Command | Options |
|---|---|
| `subset` | |
| `index` | `--recreate` |
| `search QUERY` | `--method <method>` (default `bm25`), `--size N` (default 10) |
| `eval` | `--split dev\|test` (default test), `--methods a,b,c` (default all), `--limit N` (first N queries) |
| `tune [fusion\|rerank\|rerank-esci\|understand]` | default `fusion`; `rerank-esci` sweeps the fine-tuned reranker's depth (needs `models/reranker-esci/`); `understand` compares the methods with and without query understanding |
| `train-rerank` | `--epochs N` (default 2); needs the `train` extra (torch, transformers < 5, onnx) |
| `gate` | `--update` |
| `serve` | `--port N` (default 8001) |

## Ports

| Port | Service | Bound to |
|---|---|---|
| 9200 | OpenSearch | 127.0.0.1 |
| 8001 | model server | 127.0.0.1 |
| 8080 | search API, web UI, MCP | 127.0.0.1 |
| 5173 | Vite dev server (`npm run dev`), optional | localhost |
| 11434 | Ollama, optional (answers, query understanding) | 127.0.0.1 (Ollama's default) |

## Search API

`GET /api/search`

| Parameter | Default | Rules |
|---|---|---|
| `q` | required | 1-300 characters after trimming |
| `method` | `hybrid-minmax` | `bm25`, `vector`, `hybrid-minmax`, `hybrid-minmax-rerank`, `hybrid-minmax-rerank-esci`, `hybrid-minmax-understand` |
| `size` | 10 | 1-50 |
| `brand` | none | optional exact filter on `brand.keyword`, at most 100 characters |
| `color` | none | optional exact filter on `color.keyword`, at most 100 characters |
| `explain` | `false` | `true` adds each hit's per-step `scores` (below) |

```json
{
  "query": "phone 11pro max",
  "method": "vector",
  "tookMs": 107,
  "judgedSplit": "test",
  "ndcg10": 0.9083,
  "hits": [
    {"rank": 1, "productId": "B07Z4681LQ", "score": 0.8724,
     "title": "(Renewed) Apple iPhone 11 Pro Max, US Version, 256GB, Midnight - Unlocked",
     "brand": "Apple", "color": "Midnight Green", "label": "E"}
  ]
}
```

`judgedSplit`, `ndcg10` and `label` appear only for labelled queries (`label` is `E`, `S`, `C`, `I` or `unjudged`). `ndcg10` is computed over the returned hits; with `size` below 10 it is lower than the evaluation's. With a `brand` or `color` filter, hits are still labelled but `ndcg10` is omitted: a filtered list isn't comparable with the evaluation. With `hybrid-minmax-understand`, the response adds `"understood": {"search": "…", "exclude": ["…"]}`.

With `explain=true`, each hit adds `"scores": {"bm25": 8.12, "vector": 0.872, "fused": 0.5, "rerank": 1.99}`: the raw BM25 score and the vector similarity for the searched text (two extra queries restricted to the returned ids, run after ranking), the hybrid score before reranking (hybrid methods), and the cross-encoder score (rerank methods, top `rerank-depth` only). Missing keys don't apply, or the step didn't find the product. Ranking and `tookMs` are the same as without `explain`.

Errors: `400 {"error": "query must be 1-300 characters"}` (and similar for size, method, brand and colour); `502 {"error": "search backend unavailable (…)"}` when OpenSearch or the model server fails (`/api/answer` says "LLM unavailable (…)" when Ollama fails). A method whose model isn't loaded (e.g. `hybrid-minmax-rerank-esci` before `make train-rerank`) also fails with 502; check `/api/methods` first.

Other endpoints:

| Endpoint | Parameters | Returns |
|---|---|---|
| `GET /api/methods` | | `{"methods": [{"id": "bm25", "available": true}, …], "best": "hybrid-minmax-rerank-esci"}`; `best` is `hybrid-minmax-rerank-esci` when the model server has the fine-tuned reranker, else `hybrid-minmax-rerank` |
| `GET /api/queries/random` | `split` (optional: `train`, `dev` or `test`; default any) | `{"query", "split", "judged"}`: a random labelled query; 400 if there are none (no `data/subset`) |
| `GET /api/queries/suggest` | `q` (≤ 300 characters), `limit` (1-20, default 8) | `[{"query", "split", "judged"}]`: labelled queries containing every typed word, case-insensitive, those starting with the text first; 400 outside the limits |
| `GET /api/answer` | `q` (1-300), `method` (default: the best available), `brand`, `color` | `{"query", "method", "answer", "products": [top 3 hits], "tookMs"}`: "Compare the top 3", a local LLM answer grounded on the top 3, citing `[1]`-`[3]`, at most 1,200 characters; not evaluated. 400 on bad input, 502 when the LLM (Ollama) or the search backend fails |
| `GET /api/answer/stream` | as `/api/answer` | Server-Sent Events: `products` (`{"method", "products"}`), then `token` events (`{"t": "…"}`) as the model writes, then `done` (`{"answer", "tookMs"}`: the checked answer, which replaces the streamed text). Any failure, including bad input, is a single `error` event (`{"error": "…"}`) on a 200 stream |
| `GET /api/evals` | | `{"test": …, "devFusion": …, "devRerank": …}`: the committed result files (missing ones are omitted) |
| `GET /actuator/health` | | `{"status": "UP"}` |
| `GET /` | | the web UI (`web/dist`) |
| `POST /mcp` | | MCP, Streamable HTTP |

## MCP tool

Server name `krank-search`, endpoint `http://127.0.0.1:8080/mcp` (Streamable HTTP).

| Tool | Arguments | Returns |
|---|---|---|
| `search_products` | `query` (string, required), `size` (integer 1-20, default 5) | numbered text: `1. <title> \| brand: … \| colour: … \| id: …`, ranked by the best available method (hybrid + fine-tuned rerank when trained, else hybrid + rerank) |

Client configuration (VS Code `mcp.json`; other clients use the same URL):

```json
{ "servers": { "krank-search": { "type": "http", "url": "http://127.0.0.1:8080/mcp" } } }
```

## Model server

Used by the API; local only.

| Endpoint | Body | Returns |
|---|---|---|
| `GET /health` | | `{"status": "ok", "embed_model": …, "rerank_model": …, "rerankers": ["base", "esci"], "understand": true}` (`esci` only when `models/reranker-esci/` exists) |
| `POST /embed` | `{"texts": ["…"]}` (1-100, each ≤ 300 characters) | `{"model": …, "vectors": [[…384 floats…]]}` (normalised, with the bge query prefix) |
| `POST /rerank` | `{"query": "…", "texts": ["…"], "model": "base"}` (1-100 texts, each ≤ 2,000 characters; `model` optional: `base` (default) or `esci`) | `{"model": …, "scores": [ … ]}` (one per text, higher is better); unknown `model` → 400 |
| `POST /understand` | `{"query": "…"}` (1-300 characters) | `{"search": "…", "exclude": ["…"]}`; queries without a negation word come back unchanged without calling the LLM; 502 when Ollama is down |

Requests need `Content-Length` (411 otherwise) and at most 512 KB (413); invalid bodies get 400.

## Methods

| Name | CLI | API / UI | Notes |
|---|---|---|---|
| `bm25-title` | yes | | title only |
| `bm25-best-fields` | yes | | best_fields, tie_breaker 0.3 |
| `bm25` | yes | yes ("BM25") | cross_fields, boosted |
| `vector` | yes | yes ("Vector") | k-NN, HNSW |
| `hybrid-rrf` | yes | | RRF, rank constant 60 |
| `hybrid-minmax` | yes | yes ("Hybrid") | min-max, BM25 weight 0.5 |
| `hybrid-minmax-rerank` | yes | yes ("Hybrid + rerank") | + off-the-shelf cross-encoder on the top 10 |
| `hybrid-minmax-rerank-esci` | yes | yes ("Hybrid + fine-tuned rerank", the default when available) | + cross-encoder fine-tuned on ESCI train labels, top 10; best on test; needs `make train-rerank` |
| `hybrid-minmax-understand` | yes | yes ("Hybrid + LLM understanding (experiment)") | LLM splits negations into search text + excluded title phrases; lost on test |
| `hybrid-minmax-rerank-esci-understand` | yes | | the same, then the fine-tuned reranker; lost on test |

## Environment variables

| Variable | Default | Used by |
|---|---|---|
| `KR_OPENSEARCH_URL` | `http://localhost:9200` | CLI, API (plain HTTP only to localhost) |
| `KR_INDEX` | `products` | CLI, API |
| `KR_EMBED_MODEL` | `BAAI/bge-small-en-v1.5` | CLI, model server (changing it needs `make index REBUILD=1`) |
| `KR_RERANK_MODEL` | `Xenova/ms-marco-MiniLM-L-6-v2` | CLI, model server (any fastembed `TextCrossEncoder` model) |
| `KR_MODEL_URL` | `http://127.0.0.1:8001` | API |
| `KR_LLM_MODEL` | `qwen3:4b-instruct` | CLI, model server (query understanding), API (answers) |
| `KR_LLM_OFFLINE` | `0` | CLI, model server: `1` never calls the LLM; queries missing from the cache are searched unchanged (CI, fresh clones) |
| `KR_OLLAMA_URL` | `http://127.0.0.1:11434` | CLI, model server, API |
| `KR_REPO_DIR` | `..` (relative to `api/`) | API: where `data/subset`, `evals/` and `web/dist` are |
| `KR_UI` | `http://localhost:8080` | `make screenshots` |
| `CHROME` | the macOS Chrome path | `make screenshots` |

API settings in `api/src/main/resources/application.yml`: `krank.bm25-weight` (0.5), `krank.rerank-depth` (10), both chosen on dev; `spring.ai.ollama.chat.options` (model `${KR_LLM_MODEL}`, temperature 0, `num-predict` 300) for answers.

## Files

| Path | Content |
|---|---|
| `data/subset/queries.jsonl` | `{"query_id", "query", "split"}` |
| `data/subset/qrels.jsonl` | `{"query_id", "product_id", "label"}`, label E/S/C/I |
| `data/subset/products.jsonl` | `{"product_id", "title", "brand", "color", "bullets", "description"}` |
| `data/subset/stats.json` | split sizes, product count, label counts |
| `data/embeddings/<model>.npy` + `.json` | cached product vectors and their metadata |
| `evals/results/test.json` | per method: metrics, latency, NDCG by query type; `code_fingerprint`; disagreement examples |
| `evals/results/dev-fusion.json`, `dev-rerank.json`, `dev-rerank-esci.json`, `dev-understand.json` | the dev sweeps |
| `evals/cache/understand.jsonl` | `{"version", "query", "answer"}` per line: LLM query-understanding answers, committed; `version` is a hash of model + prompt |
| `data/cache/understand-live.jsonl` | the same, for new queries seen by the live model server (git-ignored) |
| `models/reranker-esci/` | `model.onnx`, tokenizer, config and `training.json` (settings, pair count, seconds) from `make train-rerank` (git-ignored) |
| `evals/baseline.json` | `{"tolerance", "split", "ndcg@10": {method: value}}`, what CI compares with |
| `evals/RESULTS.md` | generated report, do not edit |
