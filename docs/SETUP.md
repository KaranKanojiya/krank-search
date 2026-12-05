# Setup: prerequisites and running KRank Search on a Mac

[Docs index](README.md) · [Project README](../README.md)

**On this page:** [1. Prerequisites](#1-prerequisites) · [2. Install](#2-install) · [3. First run](#3-first-run) · [4. Day-to-day](#4-day-to-day) · [5. Corporate networks](#5-corporate-networks) · [6. Troubleshooting](#6-troubleshooting)

## 1. Prerequisites

| Tool | Version | Check | Used for |
|---|---|---|---|
| Docker Desktop (or Colima) | recent, **at least 4 GB memory** for the VM | `docker info` | OpenSearch |
| Python | **3.12** | `python3.12 --version` | data, indexing, evaluation, model server |
| Java | **21** | `java -version` | search API |
| Maven | 3.8+ | `mvn -v` | building the API |
| Node.js | **22** (20 works) | `node -v` | building the web UI |
| curl, make | any | | downloads, commands |
| Google Chrome | any | | only for `make screenshots` |
| Ollama | recent, optional | `ollama list` | "Compare the top 3" answers and LLM query understanding (`qwen3:4b-instruct`) |
| PyTorch, transformers < 5, onnx | optional (`train` extra) | | only for `make train-rerank`; uses an Apple-silicon GPU (MPS) or CUDA when present, else the CPU |

Measured on an Apple M-series Mac with everything running:

| Component | Memory |
|---|---|
| OpenSearch container (1 GB heap, capped at 2 GB) | 1.6 GB |
| Search API (Java) | 0.3 GB |
| Model server (Python: embedding model + cross-encoder) | 0.3 GB |
| **Total** | **about 2.2 GB** |

| Disk | Size |
|---|---|
| ESCI download (`data/raw`) | 1.1 GB |
| Subset + cached product embeddings (`data/subset`, `data/embeddings`) | 0.24 GB |
| OpenSearch image + index volume | 2.2 GB + 0.24 GB |
| Python venv, Node packages, Maven cache for the API | 0.4 GB, 0.1 GB, ~0.3 GB |
| Models (bge-small 0.07 GB, MiniLM cross-encoder 0.08 GB) | 0.15 GB |
| Fine-tuned reranker (`models/reranker-esci/`, optional) | 0.09 GB |
| **Total** | **about 5 GB** |

Not counted: the optional `train` extra (PyTorch and transformers) and the Ollama model.

`make subset` briefly needs about **5.6 GB** of RAM while it scans the 1.1 GB product file. Any 16 GB Mac is fine.

## 2. Install

```bash
git clone https://github.com/KaranKanojiya/krank-search.git
cd krank-search
make setup     # python/.venv with the krank package and dev tools
make test      # 59 Python unit tests, no OpenSearch or data needed
make api-test  # 22 Java unit tests
make web       # build the UI into web/dist
```

## 3. First run

```bash
make up        # OpenSearch on http://localhost:9200 (waits until it answers)
make data      # download ESCI, about 1.2 GB, once
make subset    # 3,000 train / 500 dev / 1,000 test queries + 85,369 products
make index     # embed every product (cached) and load the index
```

`make index` is the slow step the first time: embedding 85k products on the CPU took **15-45 minutes** (it depends on the machine and what else is running). The vectors are cached in `data/embeddings/`, so later rebuilds (`make index REBUILD=1`) take a couple of minutes.

Then, in two terminals:

```bash
make serve     # terminal 1: model server on 127.0.0.1:8001 (downloads two small models on first start)
make api       # terminal 2: search API, web UI and MCP on http://127.0.0.1:8080
```

Open **http://localhost:8080**. The [web UI walkthrough](CONSOLE.md) shows what to try.

### Optional: the fine-tuned reranker

The best method, `hybrid-minmax-rerank-esci`, needs a model that is not in git (`models/` is git-ignored, ~91 MB). Train it once:

```bash
python/.venv/bin/pip install -e 'python[train]'   # torch, transformers<5, onnx
make train-rerank   # fine-tune on the train labels (about 10 min on an Apple-silicon GPU), then the dev depth sweep
```

Then restart `make serve`; its log lists the `esci` reranker, and the UI and MCP tool switch to it. Until then they use `hybrid-minmax-rerank`.

### Optional: a local LLM

"Compare the top 3" in the UI (`/api/answer`) and the query-understanding experiment use Ollama:

```bash
brew install ollama            # or the installer from ollama.com
ollama serve                   # if it isn't already running as an app
ollama pull qwen3:4b-instruct
```

Without Ollama everything else works; the answer button shows an error. Evaluations of query understanding replay `evals/cache/understand.jsonl` and need no LLM (`KR_LLM_OFFLINE=1` makes sure of that). Everything runs locally: no data leaves the machine.

Reproduce the numbers (optional):

```bash
make tune          # dev: hybrid weight sweep (~2 min)
make tune-rerank   # dev: rerank depth sweep (~12 min)
make train-rerank  # train: fine-tune the reranker, then its dev depth sweep (optional, see above)
make tune-understand  # dev: LLM query understanding (cached answers; Ollama only for new ones)
make eval          # test: every method, writes evals/RESULTS.md (~3 min)
make gate          # what CI checks
```

## 4. Day-to-day

| I want to… | Run |
|---|---|
| try a query in the terminal | `make search Q="running shoes for flat feet" M=hybrid-minmax-rerank` |
| change ranking code | edit, `make test`, `make eval`, `make gate`, commit code **and** `evals/` |
| accept new results as the CI baseline | `make gate UPDATE=1` (only when results improve, or a drop is deliberate) |
| work on the UI with hot reload | `cd web && npm run dev` → http://localhost:5173 (proxies `/api` to :8080) |
| refresh the doc screenshots | everything running (and Ollama, for the answer shot), then `make screenshots` |
| see which methods the running API can serve | `curl http://127.0.0.1:8080/api/methods` |
| stop OpenSearch | `make down` (the index volume is kept) |

## 5. Corporate networks

| Symptom | Fix |
|---|---|
| `npm install` hangs | your global npm registry is a private mirror. `web/.npmrc` pins the public registry; if that is blocked too, point `registry=` at your mirror for this folder only |
| `make data` fails | the files come from `media.githubusercontent.com` (Git LFS). Download the two parquet files in a browser into `data/raw/` |
| model download fails on first `make index` / `make serve` / `make train-rerank` | fastembed and transformers download from Hugging Face. Set `HF_ENDPOINT` to a mirror, or copy the cache from another machine |
| `pip install -e 'python[train]'` fails | PyTorch is large; point `PIP_INDEX_URL` at your mirror |
| `ollama pull` fails | Ollama honours `HTTPS_PROXY`; set it for the Ollama app or `ollama serve` |
| Maven can't resolve Spring | configure your mirror in `~/.m2/settings.xml` |
| TLS errors behind an inspecting proxy | add the proxy's root certificate to the JDK (`keytool -importcert`) and Python (`SSL_CERT_FILE`) |

## 6. Troubleshooting

| Problem | Cause and fix |
|---|---|
| `make up` says OpenSearch did not answer | it can report healthy before the port answers; run `make up` again, or `docker logs krank-search-opensearch-1`. Give Docker at least 4 GB |
| UI shows "search backend unavailable" | OpenSearch (`make up`) or the model server (`make serve`) is not running. BM25 works without the model server; vector, hybrid and rerank need it |
| UI loads but says "Not found" at `/` | the UI isn't built: `make web`. When running the jar by hand, run it from `api/` or set `KR_REPO_DIR` to the repository root |
| labels/NDCG missing in the UI | the API didn't find `data/subset` (same `KR_REPO_DIR` rule). The log says "loaded labels for 4500 queries" when it works |
| `make gate` says results are stale | ranking code changed since the last `make eval`. Re-run `make eval` and commit `evals/` |
| models re-download after a reboot | fastembed caches models in the system temp folder, which macOS clears occasionally. Harmless, about 150 MB |
| `make index` is very slow | it's embedding on the CPU; close heavy apps. It only happens once per catalogue |
| "Hybrid + fine-tuned rerank" is greyed out in the UI | `models/reranker-esci/` doesn't exist: run `make train-rerank`, then restart `make serve` (the API rechecks every 30 s) |
| "Compare the top 3" shows an error | Ollama isn't running or the model isn't pulled: `ollama pull qwen3:4b-instruct` |
| `make train-rerank` fails with an import error | install the extra: `python/.venv/bin/pip install -e 'python[train]'` (transformers must be < 5) |
