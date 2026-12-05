# KRank Search: run `make help` for the list of targets.
SHELL    := /bin/bash
PYTHON   ?= python3.12
VENV     := python/.venv
KR       := $(VENV)/bin/krank
COMPOSE  := docker compose -f infra/docker-compose.yml
ESCI_URL := https://media.githubusercontent.com/media/amazon-science/esci-data/main/shopping_queries_dataset
RAW      := data/raw

.PHONY: help setup test up down data subset index search eval tune tune-rerank train-rerank tune-understand gate serve api api-test web screenshots

help:  ## show this help
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  make %-8s %s\n", $$1, $$2}'

setup:  ## create python/.venv and install krank with dev dependencies
	$(PYTHON) -m venv $(VENV)
	$(VENV)/bin/pip install -q --upgrade pip
	$(VENV)/bin/pip install -q -e "python[dev]"

test:  ## unit tests (no OpenSearch or data needed)
	$(VENV)/bin/python -m pytest -q python/tests

up:  ## start OpenSearch on http://localhost:9200
	$(COMPOSE) up -d --wait
	@for i in $$(seq 1 60); do curl -sf -o /dev/null http://127.0.0.1:9200 && break; sleep 2; done
	@curl -sf -o /dev/null http://127.0.0.1:9200 && echo "OpenSearch is up on http://localhost:9200" || { echo "OpenSearch did not answer: docker logs krank-search-opensearch-1"; exit 1; }

down:  ## stop and remove the container (the index volume is kept)
	$(COMPOSE) down

data: $(RAW)/shopping_queries_dataset_examples.parquet $(RAW)/shopping_queries_dataset_products.parquet  ## download ESCI (about 1.2 GB, once)

$(RAW)/%.parquet:
	@mkdir -p $(RAW)
	curl -fL --retry 3 -o $@.part "$(ESCI_URL)/$*.parquet" && mv $@.part $@

subset: data  ## build data/subset: 3,000 train, 500 dev, 1,000 test queries and their judged products
	$(KR) subset

index:  ## embed products (cached) and load them into OpenSearch; REBUILD=1 to recreate
	$(KR) index $(if $(REBUILD),--recreate,)

search:  ## try a query: make search Q="running shoes for flat feet" M=hybrid-rrf
	$(KR) search "$(Q)" --method $(or $(M),bm25)

eval:  ## measure every method on the test queries; writes evals/RESULTS.md
	$(KR) eval --split test

tune:  ## sweep the hybrid fusion weight on the dev queries
	$(KR) tune fusion

tune-rerank:  ## sweep the cross-encoder rerank depth on the dev queries
	$(KR) tune rerank

train-rerank:  ## fine-tune the cross-encoder on ESCI train labels into models/ (needs `pip install -e 'python[train]'`)
	$(KR) train-rerank
	$(KR) tune rerank-esci

tune-understand:  ## measure LLM query understanding on the dev queries (needs Ollama; cached in evals/cache)
	$(KR) tune understand

gate:  ## CI eval gate: results fresh, NDCG@10 not regressed (UPDATE=1 accepts a new baseline)
	$(KR) gate $(if $(UPDATE),--update,)

serve:  ## model server for the API (query embeddings, reranking) on http://127.0.0.1:8001
	$(KR) serve

web:  ## build the web UI into web/dist (the API serves it on http://localhost:8080)
	cd web && npm ci --no-fund --no-audit && npm run build

screenshots:  ## regenerate docs/images from a live run of the UI (needs up, serve, api and Chrome)
	cd web && npm run screenshots

api:  ## search API, web UI and MCP tool on http://127.0.0.1:8080 (needs `make up` and `make serve`)
	mvn -q -f api/pom.xml spring-boot:run

api-test:  ## Java unit tests
	mvn -q -B -f api/pom.xml test
