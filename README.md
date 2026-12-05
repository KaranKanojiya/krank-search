# KRank Search

**Hybrid product search on a real relevance benchmark: every ranking idea is measured against human judgements before it ships.**

<table>
  <tr>
    <td><b>Stack</b></td>
    <td>
      <img alt="Python 3.12" src="https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white">&nbsp;&nbsp;
      <img alt="Java 21" src="https://img.shields.io/badge/Java-21-ED8B00?logo=openjdk&logoColor=white">&nbsp;&nbsp;
      <img alt="Spring Boot 3.5" src="https://img.shields.io/badge/Spring%20Boot-3.5-6DB33F?logo=springboot&logoColor=white">&nbsp;&nbsp;
      <img alt="React + TypeScript" src="https://img.shields.io/badge/React-TypeScript-3178C6?logo=typescript&logoColor=white">&nbsp;&nbsp;
      <img alt="Docker Compose" src="https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white">
    </td>
  </tr>
  <tr>
    <td><b>Search</b></td>
    <td>
      <img alt="OpenSearch 3.10" src="https://img.shields.io/badge/OpenSearch-3.10-005EB8?logo=opensearch&logoColor=white">&nbsp;&nbsp;
      <img alt="BM25 + HNSW" src="https://img.shields.io/badge/BM25%20%2B%20HNSW-hybrid-555555">&nbsp;&nbsp;
      <img alt="Cross-encoder reranker" src="https://img.shields.io/badge/Reranker-cross--encoder-FF6F00?logo=onnx&logoColor=white">&nbsp;&nbsp;
      <img alt="bge-small-en-v1.5" src="https://img.shields.io/badge/Embeddings-bge--small--en--v1.5-FFD21E?logo=huggingface&logoColor=black">
    </td>
  </tr>
  <tr>
    <td><b>AI</b></td>
    <td>
      <img alt="MCP" src="https://img.shields.io/badge/MCP-search__products-111111?logo=modelcontextprotocol&logoColor=white">&nbsp;&nbsp;
      <img alt="Spring AI 1.1" src="https://img.shields.io/badge/Spring%20AI-1.1-6DB33F?logo=spring&logoColor=white">&nbsp;&nbsp;
      <img alt="fastembed ONNX" src="https://img.shields.io/badge/fastembed-ONNX%2C%20CPU-005CED?logo=onnx&logoColor=white">
    </td>
  </tr>
  <tr>
    <td><b>Project</b></td>
    <td>
      <img alt="License MIT" src="https://img.shields.io/badge/License-MIT-blue">&nbsp;&nbsp;
      <img alt="NDCG@10" src="https://img.shields.io/badge/NDCG%4010-0.501%20(test)-2EA44F">&nbsp;&nbsp;
      <img alt="Data ESCI" src="https://img.shields.io/badge/data-Amazon%20ESCI-FF9900?logo=amazon&logoColor=white">&nbsp;&nbsp;
      <a href="https://github.com/KaranKanojiya/krank-search/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/KaranKanojiya/krank-search/actions/workflows/ci.yml/badge.svg"></a>
    </td>
  </tr>
</table>

| Overview | Try it | Proof | Deep dive |
|---|---|---|---|
| [What it is](#what-it-is) · [Results](#results) | [Quick start](#quick-start) · [Requirements](#requirements) · [Setup guide](docs/SETUP.md) · [Web UI walkthrough](docs/CONSOLE.md) | [Evals in CI](#evals-in-ci) · [Full results](evals/RESULTS.md) | [Concepts](docs/CONCEPTS.md) · [Architecture](docs/ARCHITECTURE.md) · [Security](docs/SECURITY.md) · [All docs](#documentation) |

![Comparing methods on one query, with the human labels](docs/images/compare.png)

## What it is

KRank Search finds products in a catalogue of **85,369 real Amazon products** for **real shopping queries**, using keyword search, meaning-based (vector) search, a blend of both, and a reranker. Every method is scored on 1,000 test queries against **human relevance labels** from Amazon's Shopping Queries Dataset ([ESCI](https://github.com/amazon-science/esci-data), Apache-2.0).

It is built around the problems product search really has:

| Problem | How KRank handles it |
|---|---|
| Keyword search misses meaning: `girly girl shirts` (the brand is *Girlie* Girl), `phone 11pro max` (one unknown token) | vector search over an HNSW index of `bge-small-en-v1.5` embeddings |
| Vector search misses specifics: `baldi's`, `vrla 12v 5ah` | BM25 with field boosts and a light-stemming analyzer stays in the mix |
| Blending the two by gut feeling | hybrid query in OpenSearch with a search pipeline; RRF and min-max fusion both measured, the weight swept on a separate dev set |
| The right product is in the top 50 but not the top 3 | a cross-encoder reads query and product together and reorders the top 10; depth measured, not guessed |
| "It feels better" | NDCG@10, MRR@10 and recall@100 per method and per query type; tune on dev, report on test |
| Quality quietly regressing | a CI gate that fails when ranking code changed without re-measuring, or when any method's NDCG@10 dropped |
| Using search from other apps and AI assistants | a Java Spring Boot API (REST) with an MCP tool, `search_products`, and a web UI that shows the human labels |

```mermaid
flowchart LR
    ui["Web UI<br/>React + TypeScript"] -->|"REST"| api
    ai["AI assistant"] -->|"MCP: search_products"| api
    api["Search API<br/>Java, Spring Boot,<br/>Spring AI MCP"] -->|"embed query,<br/>rerank top 10"| models["Model server<br/>Python, fastembed"]
    api -->|"one hybrid request"| os[("OpenSearch 3.10<br/>BM25 + HNSW<br/>min-max fusion pipeline")]
    cli["krank CLI<br/>index, eval, tune"] --> os
    cli --> evals[("evals/<br/>results + baseline")]
    ci["CI eval gate"] --> evals
```

## Results

Test set: 1,000 queries, every query searching all 85,369 products; unjudged results count as irrelevant. Weights and depths chosen on the 500-query dev set.

| Method | NDCG@10 | MRR@10 | Recall@100 | p50 ms |
|---|---|---|---|---|
| `bm25-title` | 0.4308 | 0.5757 | 0.6941 | 5.1 |
| `bm25` (cross_fields, boosted) | 0.4462 | 0.5944 | 0.7314 | 5.5 |
| `vector` (bge-small, HNSW) | 0.4535 | 0.5880 | 0.7416 | 6.5 |
| `hybrid-rrf` | 0.4778 | 0.6142 | **0.7908** | 9.9 |
| `hybrid-minmax` (BM25 weight 0.5) | 0.4906 | 0.6284 | 0.7880 | 9.9 |
| `hybrid-minmax-rerank` (cross-encoder, top 10) | **0.5005** | **0.6503** | 0.7880 | 72.6 |

- **Hybrid beats the best single method by +0.037 NDCG@10 (+8%)**, and wins on every query type: short, long, with numbers, naming a brand, with negations.
- **The reranker adds +0.010 NDCG@10 and +0.022 MRR@10** for ~60 ms of CPU. On dev, reranking deeper than 10 was slower and slightly worse: an off-the-shelf web-search model promotes accessories that repeat the query's words. Fine-tuning it on the 3,000 training queries is the next step.
- Latency is per query on a laptop, excluding query embedding (3.57 ms per query, batched).

Per query type, the disagreement examples and the dev sweeps: [evals/RESULTS.md](evals/RESULTS.md).

## Evals in CI

The full evaluation needs the 1.2 GB dataset and an embedded index, which don't fit a CI runner. So CI checks the committed results (`make gate`, `python/src/krank/gate.py`):

1. **Fresh**: `evals/results/test.json` stores a fingerprint of the ranking code (`search.py`, `rerank.py`, `embed.py`, `index.py`, `text.py`, `metrics.py`, `data.py`). Change one without re-running `make eval` and the build fails:
   ```text
   FAIL results are stale: produced by ranking code <old hash>, current is <new hash>; run `make eval` and commit evals/
   ```
2. **No regression**: each method's NDCG@10 must stay within 0.005 of `evals/baseline.json`. Raising the baseline is an explicit step (`make gate UPDATE=1`).

The workflow also runs the Python unit tests, the Java build and tests, and the UI type check and build.

## Quick start

```bash
make setup && make test        # Python 3.12 venv, unit tests
make up                        # OpenSearch on :9200 (Docker)
make data && make subset       # ESCI download (1.2 GB, once) → 4,500 queries, 85,369 products
make index                     # embed products (15-45 min the first time, then cached) and load
make web                       # build the UI
make serve                     # terminal 1: model server on :8001
make api                       # terminal 2: API, UI and MCP on http://localhost:8080
```

Open **http://localhost:8080** and click a labelled query. Then try the API and MCP:

```bash
curl "http://127.0.0.1:8080/api/search?q=insulated+water+bottle&method=hybrid-minmax-rerank&size=5"
```

```json
{ "servers": { "krank-search": { "type": "http", "url": "http://127.0.0.1:8080/mcp" } } }
```

Reproduce the numbers: `make tune`, `make tune-rerank`, `make eval`, `make gate`. Prerequisites, corporate networks and troubleshooting: [docs/SETUP.md](docs/SETUP.md).

## Requirements

Measured on an Apple M-series Mac with everything running:

| Component | Memory |
|---|---|
| OpenSearch container (1 GB heap) | 1.6 GB |
| Search API (Java) | 0.3 GB |
| Model server (embedding model + cross-encoder) | 0.3 GB |
| **Total** | **about 2.2 GB** |

| | Minimum | Notes |
|---|---|---|
| Machine | any Mac or Linux box; Apple Silicon recommended | all models run on the CPU, no GPU, no LLM, no API keys |
| RAM | **8 GB** (16 GB comfortable) | `make subset` peaks at ~5.6 GB once |
| Free disk | **about 5 GB** | dataset 1.1 GB, OpenSearch image and index 2.4 GB, subset and embeddings 0.24 GB, models 0.15 GB, venv/Node/Maven 0.8 GB |
| Tools | Docker, Python 3.12, Java 21, Maven, Node 22 | Chrome only for `make screenshots` |

No tokens: nothing calls a hosted model.

## Security design

Summary below; the threat model, every control with its code and test, and what isn't covered are in [docs/SECURITY.md](docs/SECURITY.md).

| Concern | Control | Where |
|---|---|---|
| Unauthenticated services on the network | OpenSearch, the model server and the API all bind to 127.0.0.1 | `docker-compose.yml`, `serve.py`, `application.yml` |
| Clear-text traffic to other hosts | plain HTTP refused for anything but localhost | `config.py`, `KrankProperties.java` |
| Search injection | queries are values in `multi_match` / `knn`, never parsed query syntax | `search.py`, `QueryBuilder.java` |
| Abusive input | query 1-300 characters, size limits, model server body and batch limits | `Searcher.search`, `SearchService.validate`, `serve.py` |
| XSS through product text | React escaping, no raw HTML; HTML stripped from product text at subset time | `web/src`, `text.py` |
| Path traversal | result files served by fixed name only | `EvalsController.java` |
| Silent quality regressions | CI eval gate | `gate.py`, `.github/workflows/ci.yml` |

## Design decisions

| Decision | Why |
|---|---|
| Real public relevance labels | numbers mean something only against human judgements; ESCI is the standard product-search benchmark |
| Tune on dev, report on test | test numbers chosen on test flatter the system |
| Min-max fusion over RRF | measured: 0.4906 vs 0.4778 NDCG@10; RRF discards score gaps, which matter when one side is confident |
| Fusion inside OpenSearch (search pipeline) | one round trip; fusion is configuration, not app code |
| Rerank depth 10 | measured on dev: 20, 50 and 100 were slower and not better |
| Python model server behind the Java API | the API uses the exact models and preprocessing that were evaluated, and loads them once |
| CI checks committed results with a code fingerprint | the dataset doesn't fit CI; "forgot to re-measure" becomes a failing build |
| Human labels shown in the UI | anyone can see whether a result is right, not just the metrics |
| A `rewrite` hook that does nothing yet | query understanding (phase 3) can be added and measured as one more method without touching the API or UI |

## Project layout

```text
python/       Python package `krank`: subset builder, indexing, search methods, reranking, evaluation,
              reports, CI gate, model server, CLI; tests/
api/          Java Spring Boot search API: REST, MCP tool, labels, eval results, serves the UI
web/          React + TypeScript UI (Vite); scripts/screenshots.mjs regenerates docs/images
evals/        RESULTS.md (generated), results/*.json, baseline.json (what CI compares with)
infra/        docker-compose.yml: OpenSearch 3.10
docs/         concepts, setup, web UI walkthrough, architecture, security, reference, glossary
data/         downloaded and derived data (git-ignored, see NOTICE)
```

## Documentation

| I want to… | Read |
|---|---|
| understand what it does, in plain words | [docs/CONCEPTS.md](docs/CONCEPTS.md) |
| install and run it, including behind a corporate proxy | [docs/SETUP.md](docs/SETUP.md) |
| use the web UI, with screenshots | [docs/CONSOLE.md](docs/CONSOLE.md) |
| see the design: index, methods, reranking, API and MCP, evaluation, CI gate | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| see the threat model and every control with its test | [docs/SECURITY.md](docs/SECURITY.md) |
| look up a command, endpoint, MCP tool, setting or file format | [docs/REFERENCE.md](docs/REFERENCE.md) |
| look up a term (BM25, HNSW, RRF, cross-encoder, NDCG…) | [docs/GLOSSARY.md](docs/GLOSSARY.md) |

## Roadmap

- [x] Phase 0-2: ESCI subset, evaluation harness (NDCG, MRR, recall, per query type), BM25 variants, vector search over HNSW, hybrid fusion (RRF and min-max) tuned on dev
- [x] Phase 4: cross-encoder reranking, depth tuned on dev
- [x] Phase 5: Java Spring Boot search API with an MCP tool (`search_products`, Streamable HTTP)
- [x] Phase 6: React + TypeScript UI: search with human labels and per-query NDCG, side-by-side method comparison, evals dashboard; screenshots from a live run
- [x] Phase 7: CI eval gate (fresh results, no regression), full docs
- [ ] Next: query understanding with a local LLM (phase 3, plugs into the `rewrite` hook), a reranker fine-tuned on the ESCI training queries / learning to rank, brand and colour filters, a "compare the top 3" LLM answer

## Author

Designed and built by **Karan Kanojiya** ([GitHub](https://github.com/KaranKanojiya)). Other projects: [Tier Zero](https://github.com/KaranKanojiya/tier-zero) (permission-aware support agent), [Skillet](https://github.com/KaranKanojiya/skillet) (MCP Skills, Python and Java) and [Blast Radius](https://github.com/KaranKanojiya/blast-radius) (AI-run chaos GameDays, Spring AI).

## License

Code: MIT ([LICENSE](LICENSE)). Data: ESCI, Apache-2.0, not included in this repository ([NOTICE](NOTICE)).
