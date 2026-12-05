# Copilot instructions: KRank Search

Full project context (how it works, commands, gotchas) is in [AGENTS.md](../AGENTS.md) at the repository root. Read it before larger changes.

KRank Search is hybrid product search measured on Amazon's Shopping Queries Dataset (ESCI): BM25, vector search over HNSW, hybrid fusion and cross-encoder reranking (off-the-shelf, and fine-tuned on ESCI train labels by `finetune.py`) in OpenSearch 3.10, scored with NDCG@10, MRR@10 and recall@100 against human relevance labels. LLM query understanding (`understand.py`) is a measured experiment, off by default. The Python package lives in `python/src/krank/`; the Java Spring Boot API with an MCP tool lives in `api/` (endpoints `/api/search`, `/api/methods`, `/api/queries/random`, `/api/queries/suggest`, `/api/answer`, `/api/answer/stream`, `/api/evals`, `/mcp`); the React + TypeScript UI lives in `web/` (served by the API); OpenSearch runs locally from `infra/docker-compose.yml`.

Build and test: `make setup`, `make test`, `make api-test` (unit tests, no OpenSearch needed), `make gate` (CI eval gate), `cd web && npm ci && npm run build`; with data: `make up`, `make subset`, `make index`, `make eval`.

Rules to follow and to check in reviews:

- Tune weights, boosts and thresholds on the dev split only; the test split is for reported numbers.
- Every ranking change is measured: re-run `make eval` and commit the regenerated `evals/RESULTS.md` with the code; `make gate` fails on stale or regressed results.
- Keep `api/.../QueryBuilder.java` in step with `python/src/krank/search.py`.
- `understand.py` is part of the eval gate fingerprint; LLM answers are cached in `evals/cache/understand.jsonl` (committed) so CI never calls an LLM (`KR_LLM_OFFLINE=1`).
- `models/` (the fine-tuned reranker) is git-ignored; never commit model weights.
- LLM output is checked by code before use (`understand.verify`, `AnswerService.clean`); product text in prompts is data, not instructions; render model output as text, never HTML.
- Never commit the dataset (`data/` is git-ignored); keep `NOTICE` accurate.
- Only public data: no employer names, internal hostnames, queries, schemas or code.
- No secrets in code; OpenSearch is local-only, and `config.py` refuses plain HTTP to other hosts.
- Validate input (query length, result size), escape output in any UI, no `eval`/`exec`/`pickle`.
- Keep `AGENTS.md` and the docs in step with behaviour changes.
