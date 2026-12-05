# Concepts: what KRank Search does, in plain words

[Docs index](README.md) · [Project README](../README.md) · [Glossary](GLOSSARY.md)

**On this page:** [The problem](#the-problem) · [An analogy](#an-analogy) · [The pieces](#the-pieces) · [One search, end to end](#one-search-end-to-end) · [How we know it works](#how-we-know-it-works) · [What each method is good at](#what-each-method-is-good-at) · [What is not here yet](#what-is-not-here-yet)

## The problem

A shopper types four words and expects the right product among the first ten results. Two very different things go wrong:

- **Keyword search misses meaning.** `girly girl shirts` matches products containing "girl" and "shirt", but the shopper wanted the brand *Girlie Girl Originals*. Typos (`phone 11pro max`) and synonyms (`thermos` vs `vacuum flask`) break it the same way.
- **Meaning-based search misses specifics.** A vector model knows `baldi's` is "some name", but not which product; model numbers like `vrla 12v 5ah` blur into "a battery".

Most teams pick one, or blend them by gut feeling. KRank combines them, and **measures every step** against human judgements, so each decision has a number behind it.

## An analogy

Think of a large shop with two assistants and a manager:

- **The stock clerk (BM25)** knows every label in the warehouse by heart. Ask for "vrla 12v 5ah" and he walks straight to it. Ask for "something girly to wear" and he looks blank.
- **The stylist (vector search)** understands what you mean, but is vague about exact part numbers.
- **The floor manager (hybrid fusion)** asks both, and merges their two shortlists into one.
- **The senior expert (reranker)** then reads the top ten carefully, next to your question, and reorders them. She is slow, so she only looks at the shortlist.

And there is an **inspector** (the evaluation): for 1,000 real shopping questions, people have already marked which products are exact matches, substitutes, complements or irrelevant. Every change to the shop is graded against those marks before it is kept.

## The pieces

| Piece | What it does | Where |
|---|---|---|
| Data | 4,500 real Amazon shopping queries with human labels, and the 85,369 products they judged (ESCI dataset) | `make data`, `make subset` → `data/` |
| Search engine | OpenSearch holds the products twice: as words (inverted index, for BM25) and as vectors (HNSW graph, for meaning) | `infra/docker-compose.yml`, `python/src/krank/index.py` |
| Search methods | BM25, vector, hybrid (two ways), hybrid + rerank | `python/src/krank/search.py`, `rerank.py` |
| Evaluation | runs every method over the labelled queries and scores the rankings | `python/src/krank/evaluate.py`, `metrics.py` |
| Search API | Java service the outside world calls: REST for apps, MCP for AI assistants | `api/` |
| Model server | small local Python process that turns a query into a vector and scores rerank pairs, for the Java API | `python/src/krank/serve.py` |
| Web UI | search, side-by-side comparison with the human labels, eval results | `web/` |
| CI gate | refuses changes whose measured quality dropped, or that were not measured at all | `.github/workflows/ci.yml`, `python/src/krank/gate.py` |

## One search, end to end

Query: **`girly girl shirts`**, method **Hybrid + rerank**, in the web UI.

1. The browser calls `GET /api/search?q=girly+girl+shirts&method=hybrid-minmax-rerank` on the Java API (port 8080).
2. The API checks the input (1-300 characters, 1-50 results) and asks the model server for the query's **embedding**: 384 numbers that capture its meaning.
3. The API sends **one** request to OpenSearch containing two sub-queries: a BM25 keyword query over title, brand, colour, bullets and description, and a k-NN query that walks the HNSW graph to the nearest product vectors.
4. An OpenSearch **search pipeline** normalises both score lists to 0-1 and blends them 50/50 (the weight was chosen on the dev set).
5. The API sends the top 10 (query, product text) pairs to the model server, where a **cross-encoder** reads each pair together and scores it. The top 10 are reordered by that score.
6. Because this is one of the labelled queries, the API looks up the human label for each product and computes this query's NDCG@10. The UI shows the labels as coloured chips.

Steps 2-5 take about 70 ms on a laptop CPU. Without the reranker, about 10 ms.

## How we know it works

Each method searches the full catalogue for each of 1,000 **test** queries, and the top results are compared with the human labels:

- **NDCG@10** (the headline): are the best products near the top? 1.0 is a perfect order.
- **MRR@10**: how far down is the first exact match?
- **Recall@100**: of all exact matches, how many made the top 100 (what a reranker could still fix)?

Weights and depths are chosen on a separate **dev** set of 500 queries, never on test. Otherwise the test score flatters the system. The current numbers are in the [README](../README.md#results); the full tables in [evals/RESULTS.md](../evals/RESULTS.md).

## What each method is good at

From the test set (NDCG@10 per query, see the Compare tab):

| Query | BM25 | Vector | Why |
|---|---|---|---|
| `baldi's` | 0.94 | 0.00 | a rare name: exact words win |
| `rechargeable vrla 12v 5ah 20 hour` | 0.90 | 0.03 | model numbers |
| `girly girl shirts` | 0.02 | 0.85 | the brand is "Girlie", not "girly" |
| `phone 11pro max` | 0.01 | 0.93 | "11pro" is one token for BM25, nothing matches it |

Hybrid fusion keeps most of both: it wins on every query type (short, long, numbers, brands, negations). The reranker adds a little more on average, but it is a general web-search model: on `phone 11pro max` it puts phone **cases** above phones, because the case titles repeat the query words. Training it on shopping data is the obvious next step.

## What is not here yet

- **Query understanding** (phase 3): a local LLM that turns "nike running shoes under 100" into a cleaned query plus filters. The hook exists (`rewrite` in `search.py` and `SearchService.java`); today it passes the query through unchanged.
- **Learning to rank / fine-tuned reranker**: use the 3,000 training queries to teach the ranker what shoppers mean.
- **An LLM answer** that compares the top 3 products.
