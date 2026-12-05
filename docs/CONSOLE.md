# Web UI walkthrough

[Docs index](README.md) · [Project README](../README.md) · [Glossary](GLOSSARY.md)

The web UI is a React + TypeScript app served by the search API on **http://localhost:8080** (`make web` once, then `make serve` and `make api`). Every screenshot here comes from a live run against the full 85,369-product index (`make screenshots` regenerates them).

**On this page:** [Workflows at a glance](#workflows-at-a-glance) · [Searching](#searching) · [Reading the labels](#reading-the-labels) · [Comparing methods](#comparing-methods) · [Evals](#evals) · [About](#about) · [URL options](#url-options)

## Workflows at a glance

| I want to… | Do this | Where it's explained |
|---|---|---|
| search the catalogue | **Search** tab, type a query, pick a method | [Searching](#searching) |
| see whether results are actually right | click a **labelled query** chip; read the E/S/C/I chips and the NDCG@10 badge | [Reading the labels](#reading-the-labels) |
| see why hybrid search exists | **Compare methods** → `girly girl shirts`, then `baldi's` | [Comparing methods](#comparing-methods) |
| see the measured results and tuning | **Evals** tab | [Evals](#evals) |
| see the stack | **About** | [About](#about) |

## Searching

![Search tab, empty](images/search-start.png)

Type any shopping query (up to 300 characters) and press **Search**. The method selector offers the four methods the API serves:

| Method | What it does | Typical latency |
|---|---|---|
| **BM25** | keyword match over title (×3), brand (×2), colour, bullets, description (×0.5) | ~10 ms |
| **Vector** | the query's embedding, nearest products in the HNSW graph | ~30 ms |
| **Hybrid** | both, normalised and blended 50/50 in one OpenSearch request | ~40 ms |
| **Hybrid + rerank** (default) | hybrid, then a cross-encoder reorders the top 10 | ~90 ms |

Latency here includes the query embedding and the HTTP hops; the evaluation's numbers exclude embedding, so they are lower. Changing the method re-runs the search.

Any query works. A query that isn't one of the labelled ones shows results without labels or a score:

![A query without human labels](images/search-unlabelled.png)

## Reading the labels

The six chips under the search box are **labelled test queries**: people have judged products for them. Pick one, and every result gets a chip with its human label:

![Labelled query with chips and NDCG](images/search-results.png)

| Chip | Label | Counts in NDCG as |
|---|---|---|
| **E** (green) | Exact: what the shopper asked for | 1.0 |
| **S** (amber) | Substitute: not quite, but could do | 0.1 |
| **C** (blue) | Complement: goes with it (a case for the phone) | 0.01 |
| **I** (red) | Irrelevant | 0 |
| **?** (grey) | Not judged for this query | 0 (so scores are slightly pessimistic) |

The badges show the query's **NDCG@10**, computed by the API with the same formula as the evaluation, and how many exact matches made the top 10.

The screenshot above is an honest weak spot: for `phone 11pro max`, the reranker puts two phone **cases** (C) first, because their titles repeat the query words. The off-the-shelf cross-encoder was trained on web search, not on shopping. On average it still helps (+0.010 NDCG@10 on test), and fine-tuning it on the ESCI training queries is the next step.

## Comparing methods

The **Compare methods** tab runs one query through BM25, Vector and Hybrid + rerank side by side. Outlined rows are products all three found.

![Vector wins: girly girl shirts](images/compare.png)

`girly girl shirts`: BM25 scores **0.022**: it finds products with "girl" and "shirts" in them, but the shopper meant the brand *Girlie Girl Originals*, which keyword matching can't connect to "girly". Vector search understands it (**0.846**), and hybrid + rerank keeps most of that (**0.804**).

![Keyword wins: baldi's](images/compare-keyword-wins.png)

`baldi's`: the opposite. The name means nothing to the embedding model, so vector search returns Italian tea and biscuits (**0.000**). BM25 matches the exact word (**0.941**). Hybrid + rerank gets **0.905** without being told which method to trust: that is the point of fusion.

Try `phone 11pro max` (vector wins: "11pro" is a single unknown token for BM25) and `rechargeable vrla 12v 5ah 20 hour` (BM25 wins on model numbers).

## Evals

![Evals tab](images/evals.png)

The **Evals** tab reads the committed result files (`evals/results/*.json`), the same ones CI checks:

- **Test set**: every method on 1,000 labelled queries, with NDCG@10, MRR@10, recall@100 and latency. The best row is highlighted; the bar shows NDCG@10 relative to the best.
- **NDCG@10 by query type**: short, medium, long, with a number, naming a brand, with a negation. Hybrid wins every column.
- **Where keyword and vector search disagree**: the ten queries with the biggest gap either way.
- **Tuning** tables from the dev set: the hybrid BM25 weight sweep (0.5 wins) and the rerank depth sweep (10 wins; deeper was slower and slightly worse).

## About

![About](images/about.png)

How a search runs, the stack, and the data licence.

## URL options

| URL | Opens |
|---|---|
| `/?tab=search&q=baldi's&method=bm25` | Search tab, runs the query with that method |
| `/?tab=compare&q=girly girl shirts` | Compare tab, runs the query |
| `/?tab=evals` | Evals tab |
| `/?about=1` | About dialog |

Methods: `bm25`, `vector`, `hybrid-minmax`, `hybrid-minmax-rerank`.
