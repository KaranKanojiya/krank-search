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
      <img alt="fastembed ONNX" src="https://img.shields.io/badge/fastembed-ONNX%2C%20CPU-005CED?logo=onnx&logoColor=white">&nbsp;&nbsp;
      <img alt="Ollama qwen3:4b-instruct" src="https://img.shields.io/badge/Ollama-qwen3%3A4b--instruct%20(optional)-000000?logo=ollama&logoColor=white">
    </td>
  </tr>
  <tr>
    <td><b>Project</b></td>
    <td>
      <img alt="License MIT" src="https://img.shields.io/badge/License-MIT-blue">&nbsp;&nbsp;
      <img alt="NDCG@10" src="https://img.shields.io/badge/NDCG%4010-0.506%20(test)-2EA44F">&nbsp;&nbsp;
      <img alt="Data ESCI" src="https://img.shields.io/badge/data-Amazon%20ESCI-FF9900?logo=amazon&logoColor=white">&nbsp;&nbsp;
      <a href="https://github.com/KaranKanojiya/krank-search/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/KaranKanojiya/krank-search/actions/workflows/ci.yml/badge.svg"></a>
    </td>
  </tr>
</table>

| Overview | Try it | Proof | Deep dive |
|---|---|---|---|
| [What it is](#what-it-is) · [Results](#results) | [Quick start](#quick-start) · [Requirements](#requirements) · [Setup guide](docs/SETUP.md) · [Web UI walkthrough](docs/CONSOLE.md) | [Evals in CI](#evals-in-ci) · [Full results](evals/RESULTS.md) | [Concepts](docs/CONCEPTS.md) · [Architecture](docs/ARCHITECTURE.md) · [Security](docs/SECURITY.md) · [All docs](#documentation) |

![Home page: measured results, the six search methods, and how a query is ranked (BM25 + vector, min-max blend, cross-encoder rerank, top 10)](docs/images/readme-home.png)

![Results for phone 11pro max: NDCG@10 against human labels, the label of each result, rank change against Hybrid, a local LLM comparing the top 3, and the score of the top result at each step](docs/images/readme-results.png)

<sub>Six search methods, from keyword matching to a reranker fine-tuned on shopping labels: a query runs BM25 (keywords) and vector search (meaning) in one OpenSearch request, the two lists are min-max normalised and blended 50/50, and a cross-encoder reorders the top 10. Every query with human labels gets its NDCG@10. Comparing methods side by side: [web UI walkthrough](docs/CONSOLE.md#comparing-methods).</sub>

## What it is

KRank Search finds products in a catalogue of **85,369 real Amazon products** for **real shopping queries**, using keyword search, meaning-based (vector) search, a blend of both, and a reranker fine-tuned on shopping labels. Every method is scored on 1,000 test queries against **human relevance labels** from Amazon's Shopping Queries Dataset ([ESCI](https://github.com/amazon-science/esci-data), Apache-2.0).

The catalogue spans about 33,000 brands (Nike, adidas, Apple, LEGO, Samsung…) across clothing, shoes, phone accessories, toys, home and electronics: see [what you can search](docs/CONCEPTS.md#what-you-can-search).

It is built around the problems product search really has:

| Problem | How KRank handles it |
|---|---|
| Keyword search misses meaning: `girly girl shirts` (the brand is *Girlie* Girl), `phone 11pro max` (one unknown token) | vector search over an HNSW index of `bge-small-en-v1.5` embeddings |
| Vector search misses specifics: `baldi's`, `vrla 12v 5ah` | BM25 with field boosts and a light-stemming analyzer stays in the mix |
| Blending the two by gut feeling | hybrid query in OpenSearch with a search pipeline; RRF and min-max fusion both measured, the weight swept on a separate dev set |
| The right product is in the top 50 but not the top 3 | a cross-encoder reads query and product together and reorders the top 10; depth measured, not guessed |
| An off-the-shelf reranker trained on web search ranks phone cases above phones | the cross-encoder fine-tuned on 60,129 labelled pairs from the 3,000 **train** queries (`make train-rerank`); best method on test |
| "without", "no", "not" in a query | LLM query understanding measured as its own method; it **lost** on test, so it stays off by default (an honest negative result, below) |
| "It feels better" | NDCG@10, MRR@10 and recall@100 per method and per query type; tune on dev, report on test |
| Quality quietly regressing | a CI gate that fails when ranking code changed without re-measuring, or when any method's NDCG@10 dropped |
| Using search from other apps and AI assistants | a Java Spring Boot API (REST) with an MCP tool, `search_products`, and a web UI that shows the human labels |
| Narrowing and choosing | brand and colour filters, a random labelled query and autocomplete over the labelled queries, and a "Compare the top 3" answer from a local LLM, grounded only on those three products |

```mermaid
flowchart LR
    ui["Web UI<br/>React + TypeScript"] -->|"REST"| api
    ai["AI assistant"] -->|"MCP: search_products"| api
    api["Search API<br/>Java, Spring Boot,<br/>Spring AI MCP"] -->|"embed query,<br/>rerank top 10"| models["Model server<br/>Python, fastembed<br/>base + fine-tuned reranker"]
    api -->|"compare the top 3<br/>optional"| llm["Ollama<br/>qwen3:4b-instruct"]
    api -->|"one hybrid request"| os[("OpenSearch 3.10<br/>BM25 + HNSW<br/>min-max fusion pipeline")]
    cli["krank CLI<br/>index, eval, tune"] --> os
    cli --> evals[("evals/<br/>results + baseline")]
    ci["CI eval gate"] --> evals
```

## Results

Test set: 1,000 queries, every query searching all 85,369 products; unjudged results count as irrelevant. Weights and depths chosen on the 500-query dev set.

| Method | NDCG@10 | MRR@10 | Recall@100 | p50 ms |
|---|---|---|---|---|
| `bm25-title` | 0.4308 | 0.5757 | 0.6941 | 4.5 |
| `bm25` (cross_fields, boosted) | 0.4462 | 0.5944 | 0.7314 | 4.8 |
| `vector` (bge-small, HNSW) | 0.4535 | 0.5880 | 0.7416 | 5.3 |
| `hybrid-rrf` | 0.4778 | 0.6142 | **0.7908** | 8.8 |
| `hybrid-minmax` (BM25 weight 0.5) | 0.4906 | 0.6284 | 0.7880 | 8.7 |
| `hybrid-minmax-rerank` (off-the-shelf cross-encoder, top 10) | 0.5005 | 0.6503 | 0.7880 | 85.8 |
| **`hybrid-minmax-rerank-esci`** (cross-encoder fine-tuned on ESCI train, top 10) | **0.5062** | **0.6618** | 0.7880 | 85.3 |
| `hybrid-minmax-understand` (LLM query understanding, negative result) | 0.4859 | 0.6246 | 0.7696 | 8.7 |
| `hybrid-minmax-rerank-esci-understand` (negative result) | 0.4996 | 0.6491 | 0.7696 | 83.1 |

- **The best method beats BM25 by +13.4% NDCG@10** (0.5062 vs 0.4462) and MRR@10 by +0.067.
- **Hybrid beats the best single method by +0.037 NDCG@10 (+8%)**, and wins on every query type: short, long, with numbers, naming a brand, with negations.
- **The fine-tuned reranker beats the off-the-shelf one by +0.0057 NDCG@10 and +0.0115 MRR@10**, and wins or ties on every query type (with a number: 0.525 → 0.546). It fixes `phone 11pro max`: the off-the-shelf model put phone cases first (live NDCG@10 0.67 → 0.48); the fine-tuned one puts three iPhone 11 Pro Max at ranks 1-3 (0.93). It was trained on the 3,000 **train** queries only; depth 10 was chosen on dev.
- **Reranking deeper got worse** after fine-tuning (dev: 10 → 0.5171, 20 → 0.5141, 50 → 0.4905, 100 → 0.4787). Training only saw labelled products, never the unlabelled ones from deep in the list, so it was not taught to push those down. Training with hard negatives is the next step.
- **LLM query understanding lost** (negation queries 0.395 → 0.336, all queries 0.4906 → 0.4859). Products that lack something say so in their own title (`planter without drainage hole`), so excluding titles that contain the phrase removes exactly the right products. Kept as a measured method, off by default.
- Latency is per query on a laptop, excluding query embedding (4.16 ms per query, batched).

Per query type, the disagreement examples and the dev sweeps: [evals/RESULTS.md](evals/RESULTS.md).

| Rank movement + "Why #1?" | Streamed "Compare the top 3" | Dark mode |
|---|---|---|
| ![phone 11pro max: NDCG ring, label strip, rank movement against hybrid, and the per-step scores of the top result](docs/images/search-why.png) | ![phone 11pro max: a grounded LLM comparison citing the top 3](docs/images/search-answer.png) | ![girly girl shirts in dark mode](docs/images/search-dark.png) |

| Brand filter | LLM understanding (experiment) |
|---|---|
| ![running shoes filtered to Nike; filtered results are not scored](docs/images/search-filter.png) | ![multitool without knife: what the LLM searched and excluded](docs/images/search-understand.png) |

The home page has the measured headline numbers, the steps of the selected method, grouped suggested queries and an interactive "product space" background. Each result shows how far it moved against plain hybrid (animated when you switch method), and a click shows its score at each step: BM25, vector, hybrid blend, rerank. The answer streams in from a local LLM, grounded only on the top 3 products, and is **not evaluated**. More in the [web UI walkthrough](docs/CONSOLE.md).

## Evals in CI

The full evaluation needs the 1.2 GB dataset and an embedded index, which don't fit a CI runner. So CI checks the committed results (`make gate`, `python/src/krank/gate.py`):

1. **Fresh**: `evals/results/test.json` stores a fingerprint of the ranking code (`search.py`, `rerank.py`, `embed.py`, `index.py`, `text.py`, `metrics.py`, `data.py`, `understand.py`). Change one without re-running `make eval` and the build fails:
   ```text
   FAIL results are stale: produced by ranking code <old hash>, current is <new hash>; run `make eval` and commit evals/
   ```
2. **No regression**: each of the 10 methods' NDCG@10 must stay within 0.005 of `evals/baseline.json`. Raising the baseline is an explicit step (`make gate UPDATE=1`).

The LLM answers for query understanding are cached in `evals/cache/understand.jsonl` (committed), so re-runs and CI never need the LLM (`KR_LLM_OFFLINE=1`).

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

Optional extras:

```bash
python/.venv/bin/pip install -e 'python[train]'   # torch, transformers, onnx: only for fine-tuning
make train-rerank              # fine-tune the reranker into models/reranker-esci/ (~10 min on an Apple-silicon GPU), then its dev sweep
ollama pull qwen3:4b-instruct  # local LLM for "Compare the top 3" and query understanding
```

`models/` is git-ignored (~91 MB), so a fresh clone runs `make train-rerank` to get the best method; until then the API falls back to `hybrid-minmax-rerank`. Restart `make serve` after training.

Open **http://localhost:8080** and click a labelled query (or **🎲 random test query**). Then try the API and MCP:

```bash
curl "http://127.0.0.1:8080/api/search?q=insulated+water+bottle&method=hybrid-minmax-rerank-esci&size=5"
curl "http://127.0.0.1:8080/api/answer?q=insulated+water+bottle"   # needs Ollama
curl -N "http://127.0.0.1:8080/api/answer/stream?q=insulated+water+bottle"   # same, streamed (SSE)
curl "http://127.0.0.1:8080/api/search?q=phone+11pro+max&method=hybrid-minmax-rerank-esci&explain=true"   # per-step scores
```

```json
{ "servers": { "krank-search": { "type": "http", "url": "http://127.0.0.1:8080/mcp" } } }
```

Reproduce the numbers: `make tune`, `make tune-rerank`, `make train-rerank`, `make tune-understand`, `make eval`, `make gate`. Prerequisites, corporate networks and troubleshooting: [docs/SETUP.md](docs/SETUP.md).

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
| Machine | any Mac or Linux box; Apple Silicon recommended | search models run on the CPU, no API keys; a GPU (Apple MPS or CUDA) only speeds up the optional `make train-rerank`; the LLM (Ollama) is optional |
| RAM | **8 GB** (16 GB comfortable) | `make subset` peaks at ~5.6 GB once |
| Free disk | **about 5 GB** | dataset 1.1 GB, OpenSearch image and index 2.4 GB, subset and embeddings 0.24 GB, models 0.15 GB (+0.09 GB fine-tuned reranker), venv/Node/Maven 0.8 GB; the optional `train` extra and Ollama model are extra |
| Tools | Docker, Python 3.12, Java 21, Maven, Node 22 | Ollama only for the answer and query understanding; Chrome only for `make screenshots` |

No tokens: nothing calls a hosted model. The LLM runs locally in Ollama, so no data leaves the machine.

## Security design

Summary below; the threat model, every control with its code and test, and what isn't covered are in [docs/SECURITY.md](docs/SECURITY.md).

| Concern | Control | Where |
|---|---|---|
| Unauthenticated services on the network | OpenSearch, the model server and the API all bind to 127.0.0.1 | `docker-compose.yml`, `serve.py`, `application.yml` |
| Clear-text traffic to other hosts | plain HTTP refused for anything but localhost | `config.py`, `KrankProperties.java` |
| Search injection | queries are values in `multi_match` / `knn`, never parsed query syntax | `search.py`, `QueryBuilder.java` |
| Abusive input | query 1-300 characters, size limits, brand/colour ≤ 100 characters, suggest limit 1-20, model server body and batch limits | `Searcher.search`, `SearchService.validate`, `Filters.java`, `serve.py` |
| LLM output trusted blindly | query understanding: code accepts the LLM's rewrite only if it removes words and excludes phrases from the query itself; answers: product text is marked as data, citations other than [1]-[3] removed, length capped, rendered as text | `understand.py` `verify`, `AnswerService.java`, `Search.tsx` |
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
| Rerank depth 10 | measured on dev: 20, 50 and 100 were slower and not better, for both rerankers |
| Fine-tune the reranker with soft ESCI gains | the targets are the gains the metric uses (E 1, S 0.1, C 0.01, I 0); train split only, so dev and test stay clean; exported to ONNX so serving needs no PyTorch |
| Query understanding kept but off by default | it lost on test; keeping it as a measured method shows why, and the API serves the best measured method |
| API picks the best available method | `hybrid-minmax-rerank-esci` when the model server has it, else `hybrid-minmax-rerank`; used by the MCP tool, the UI default and `/api/answer` |
| LLM answer grounded on the top 3, not evaluated | it only explains products the measured search found; it is labelled "not evaluated" in the UI |
| Python model server behind the Java API | the API uses the exact models and preprocessing that were evaluated, and loads them once |
| CI checks committed results with a code fingerprint | the dataset doesn't fit CI; "forgot to re-measure" becomes a failing build |
| Human labels shown in the UI | anyone can see whether a result is right, not just the metrics |
| Query understanding as one more method | phase 3 plugged into the query hook and was measured like any other method, without changing the default |

## Project layout

```text
python/       Python package `krank`: subset builder, indexing, search methods, reranking, fine-tuning,
              query understanding, evaluation, reports, CI gate, model server, CLI; tests/
api/          Java Spring Boot search API: REST, filters, grounded answers, MCP tool, labels, eval results, serves the UI
web/          React + TypeScript UI (Vite); scripts/screenshots.mjs regenerates docs/images
evals/        RESULTS.md (generated), results/*.json, baseline.json (what CI compares with), cache/ (LLM answers)
infra/        docker-compose.yml: OpenSearch 3.10
docs/         concepts, setup, web UI walkthrough, architecture, security, reference, glossary
data/         downloaded and derived data (git-ignored, see NOTICE)
models/       the fine-tuned reranker from `make train-rerank` (git-ignored)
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
- [x] Phase 3: query understanding with a local LLM for negations, verified by code and measured: it **lost** (0.4906 → 0.4859), so it is off by default
- [x] Phase 4: cross-encoder reranking, depth tuned on dev
- [x] Phase 4b: the cross-encoder fine-tuned on the ESCI train queries: best method, 0.5062 NDCG@10
- [x] Phase 5: Java Spring Boot search API with an MCP tool (`search_products`, Streamable HTTP)
- [x] Phase 6: React + TypeScript UI: search with human labels and per-query NDCG, side-by-side method comparison, evals dashboard; screenshots from a live run
- [x] Phase 7: CI eval gate (fresh results, no regression), full docs
- [x] Extras (not evaluated): brand and colour filters, random and suggested labelled queries, a grounded "Compare the top 3" LLM answer
- [ ] Next: fine-tune with unlabelled hard negatives so deeper reranking helps; query understanding that demotes rather than excludes (or checks whether the title says "without X"); learning to rank

## Author

Designed and built by **Karan Kanojiya** ([GitHub](https://github.com/KaranKanojiya)). Other projects: [Tier Zero](https://github.com/KaranKanojiya/tier-zero) (permission-aware support agent), [Skillet](https://github.com/KaranKanojiya/skillet) (MCP Skills, Python and Java) and [Blast Radius](https://github.com/KaranKanojiya/blast-radius) (AI-run chaos GameDays, Spring AI).

## License

Code: MIT ([LICENSE](LICENSE)). Data: ESCI, Apache-2.0, not included in this repository ([NOTICE](NOTICE)).
