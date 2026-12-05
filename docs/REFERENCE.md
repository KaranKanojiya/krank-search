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
| `make eval` | test: every method → `evals/results/test.json`, `evals/RESULTS.md` |
| `make gate` | CI eval gate; `UPDATE=1` writes the current test results to `evals/baseline.json` first |
| `make serve` | model server on 127.0.0.1:8001 |
| `make api` | search API, web UI and MCP on 127.0.0.1:8080 |
| `make screenshots` | regenerate `docs/images` from the running UI (needs Chrome) |

## CLI

`python/.venv/bin/krank <command>`:

| Command | Options |
|---|---|
| `subset` | |
| `index` | `--recreate` |
| `search QUERY` | `--method <method>` (default `bm25`), `--size N` (default 10) |
| `eval` | `--split dev\|test` (default test), `--methods a,b,c` (default all), `--limit N` (first N queries) |
| `tune [fusion\|rerank]` | default `fusion` |
| `gate` | `--update` |
| `serve` | `--port N` (default 8001) |

## Ports

| Port | Service | Bound to |
|---|---|---|
| 9200 | OpenSearch | 127.0.0.1 |
| 8001 | model server | 127.0.0.1 |
| 8080 | search API, web UI, MCP | 127.0.0.1 |
| 5173 | Vite dev server (`npm run dev`), optional | localhost |

## Search API

`GET /api/search`

| Parameter | Default | Rules |
|---|---|---|
| `q` | required | 1-300 characters after trimming |
| `method` | `hybrid-minmax` | `bm25`, `vector`, `hybrid-minmax`, `hybrid-minmax-rerank` |
| `size` | 10 | 1-50 |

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

`judgedSplit`, `ndcg10` and `label` appear only for labelled queries (`label` is `E`, `S`, `C`, `I` or `unjudged`). `ndcg10` is computed over the returned hits; with `size` below 10 it is lower than the evaluation's.

Errors: `400 {"error": "query must be 1-300 characters"}` (and similar for size and method); `502 {"error": "search backend unavailable (…)"}` when OpenSearch or the model server fails.

Other endpoints:

| Endpoint | Returns |
|---|---|
| `GET /api/evals` | `{"test": …, "devFusion": …, "devRerank": …}`: the committed result files (missing ones are omitted) |
| `GET /actuator/health` | `{"status": "UP"}` |
| `GET /` | the web UI (`web/dist`) |
| `POST /mcp` | MCP, Streamable HTTP |

## MCP tool

Server name `krank-search`, endpoint `http://127.0.0.1:8080/mcp` (Streamable HTTP).

| Tool | Arguments | Returns |
|---|---|---|
| `search_products` | `query` (string, required), `size` (integer 1-20, default 5) | numbered text: `1. <title> \| brand: … \| colour: … \| id: …`, ranked by hybrid + rerank |

Client configuration (VS Code `mcp.json`; other clients use the same URL):

```json
{ "servers": { "krank-search": { "type": "http", "url": "http://127.0.0.1:8080/mcp" } } }
```

## Model server

Used by the API; local only.

| Endpoint | Body | Returns |
|---|---|---|
| `GET /health` | | `{"status": "ok", "embed_model": …, "rerank_model": …}` |
| `POST /embed` | `{"texts": ["…"]}` (1-100, each ≤ 300 characters) | `{"model": …, "vectors": [[…384 floats…]]}` (normalised, with the bge query prefix) |
| `POST /rerank` | `{"query": "…", "texts": ["…"]}` (1-100, each ≤ 2,000 characters) | `{"model": …, "scores": [ … ]}` (one per text, higher is better) |

Requests need `Content-Length` (411 otherwise) and at most 512 KB (413).

## Methods

| Name | CLI | API / UI | Notes |
|---|---|---|---|
| `bm25-title` | yes | | title only |
| `bm25-best-fields` | yes | | best_fields, tie_breaker 0.3 |
| `bm25` | yes | yes ("BM25") | cross_fields, boosted |
| `vector` | yes | yes ("Vector") | k-NN, HNSW |
| `hybrid-rrf` | yes | | RRF, rank constant 60 |
| `hybrid-minmax` | yes | yes ("Hybrid") | min-max, BM25 weight 0.5 |
| `hybrid-minmax-rerank` | yes | yes ("Hybrid + rerank") | + cross-encoder on the top 10 |

## Environment variables

| Variable | Default | Used by |
|---|---|---|
| `KR_OPENSEARCH_URL` | `http://localhost:9200` | CLI, API (plain HTTP only to localhost) |
| `KR_INDEX` | `products` | CLI, API |
| `KR_EMBED_MODEL` | `BAAI/bge-small-en-v1.5` | CLI, model server (changing it needs `make index REBUILD=1`) |
| `KR_RERANK_MODEL` | `Xenova/ms-marco-MiniLM-L-6-v2` | CLI, model server (any fastembed `TextCrossEncoder` model) |
| `KR_MODEL_URL` | `http://127.0.0.1:8001` | API |
| `KR_REPO_DIR` | `..` (relative to `api/`) | API: where `data/subset`, `evals/` and `web/dist` are |
| `KR_UI` | `http://localhost:8080` | `make screenshots` |
| `CHROME` | the macOS Chrome path | `make screenshots` |

API settings in `api/src/main/resources/application.yml`: `krank.bm25-weight` (0.5), `krank.rerank-depth` (10), both chosen on dev.

## Files

| Path | Content |
|---|---|
| `data/subset/queries.jsonl` | `{"query_id", "query", "split"}` |
| `data/subset/qrels.jsonl` | `{"query_id", "product_id", "label"}`, label E/S/C/I |
| `data/subset/products.jsonl` | `{"product_id", "title", "brand", "color", "bullets", "description"}` |
| `data/subset/stats.json` | split sizes, product count, label counts |
| `data/embeddings/<model>.npy` + `.json` | cached product vectors and their metadata |
| `evals/results/test.json` | per method: metrics, latency, NDCG by query type; `code_fingerprint`; disagreement examples |
| `evals/results/dev-fusion.json`, `dev-rerank.json` | the dev sweeps |
| `evals/baseline.json` | `{"tolerance", "split", "ndcg@10": {method: value}}`, what CI compares with |
| `evals/RESULTS.md` | generated report, do not edit |
