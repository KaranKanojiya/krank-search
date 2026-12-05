# Concepts: what KRank Search does, in plain words

[Docs index](README.md) · [Project README](../README.md) · [Glossary](GLOSSARY.md)

**On this page:** [The problem](#the-problem) · [An analogy](#an-analogy) · [The pieces](#the-pieces) · [One search, end to end](#one-search-end-to-end) · [How we know it works](#how-we-know-it-works) · [What each method is good at](#what-each-method-is-good-at) · [Teaching the reranker to shop](#teaching-the-reranker-to-shop) · [Query understanding, and why it lost](#query-understanding-and-why-it-lost) · [Compare the top 3: a grounded answer](#compare-the-top-3-a-grounded-answer) · [What is not here yet](#what-is-not-here-yet)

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
- **The senior expert (reranker)** then reads the top ten carefully, next to your question, and reorders them. She is slow, so she only looks at the shortlist. She first trained in a library (web search); KRank sent her on a shop course (fine-tuning on shopping labels).
- **The shop assistant at the till ("Compare the top 3")** reads only the three product cards in front of her and tells you how they differ. She may not talk about anything else.

And there is an **inspector** (the evaluation): for 1,000 real shopping questions, people have already marked which products are exact matches, substitutes, complements or irrelevant. Every change to the shop is graded against those marks before it is kept.

## The pieces

| Piece | What it does | Where |
|---|---|---|
| Data | 4,500 real Amazon shopping queries with human labels, and the 85,369 products they judged (ESCI dataset) | `make data`, `make subset` → `data/` |
| Search engine | OpenSearch holds the products twice: as words (inverted index, for BM25) and as vectors (HNSW graph, for meaning) | `infra/docker-compose.yml`, `python/src/krank/index.py` |
| Search methods | BM25, vector, hybrid (two ways), hybrid + rerank (off-the-shelf or fine-tuned), and an LLM query-understanding experiment | `python/src/krank/search.py`, `rerank.py`, `understand.py` |
| Fine-tuning | teaches the reranker from the 3,000 training queries' labels | `python/src/krank/finetune.py`, `make train-rerank` |
| Evaluation | runs every method over the labelled queries and scores the rankings | `python/src/krank/evaluate.py`, `metrics.py` |
| Search API | Java service the outside world calls: REST for apps, MCP for AI assistants | `api/` |
| Model server | small local Python process that turns a query into a vector, scores rerank pairs and runs query understanding, for the Java API | `python/src/krank/serve.py` |
| Local LLM (optional) | `qwen3:4b-instruct` in Ollama, for the "Compare the top 3" answer and query understanding | Ollama |
| Web UI | search with brand and colour filters, side-by-side comparison with the human labels, eval results, the top-3 answer | `web/` |
| CI gate | refuses changes whose measured quality dropped, or that were not measured at all | `.github/workflows/ci.yml`, `python/src/krank/gate.py` |

## What you can search

The catalogue is **85,369 real Amazon (US) products**: every product that people labelled for the 4,500 shopping queries used here. It isn't one category; it is whatever those shoppers searched for.

- **Brands:** about 33,300. The most common: Nike (491 products), adidas (371), Under Armour (300), Hanes (278), Amazon Essentials (263), Disney (256), Amazon Basics (213), Apple (196), LEGO (157), Samsung (153), Columbia (152), Crocs (135), Canon (117). About 4,600 products have no brand.
- **Product types** (most frequent query words): phone cases and iPhone / Samsung accessories; clothing (shirts, dresses, pants, shorts, shoes); kids, baby and toys; costumes and Christmas items; home (wall, door, table, lights); cameras, watches, hair products, books, water bottles.
- **Fields searched:** title, brand, colour, bullet points and description. ESCI has no price, rating, image or category, so neither does the index.
- **Good queries to try:** `iphone 11 case`, `nike running shoes`, `lego star wars`, `kids halloween costume`, `insulated water bottle`. A niche query still returns the closest products, which may be loosely related.
- **Scores:** any query works, but only the 4,500 labelled queries get an NDCG@10 score. Use **🎲 random test query** or the autocomplete to pick one.

## One search, end to end

Query: **`girly girl shirts`**, method **Hybrid + fine-tuned rerank** (the default), in the web UI.

1. The browser calls `GET /api/search?q=girly+girl+shirts&method=hybrid-minmax-rerank-esci` on the Java API (port 8080).
2. The API checks the input (1-300 characters, 1-50 results) and asks the model server for the query's **embedding**: 384 numbers that capture its meaning.
3. The API sends **one** request to OpenSearch containing two sub-queries: a BM25 keyword query over title, brand, colour, bullets and description, and a k-NN query that walks the HNSW graph to the nearest product vectors.
4. An OpenSearch **search pipeline** normalises both score lists to 0-1 and blends them 50/50 (the weight was chosen on the dev set).
5. The API sends the top 10 (query, product text) pairs to the model server, where a **cross-encoder** fine-tuned on shopping labels reads each pair together and scores it. The top 10 are reordered by that score.
6. Because this is one of the labelled queries, the API looks up the human label for each product and computes this query's NDCG@10. The UI shows the labels as coloured chips.

Steps 2-5 take about 85 ms on a laptop CPU. Without the reranker, about 10 ms.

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

Hybrid fusion keeps most of both: it wins on every query type (short, long, numbers, brands, negations). The off-the-shelf reranker adds a little more on average, but it is a general web-search model: on `phone 11pro max` it puts phone **cases** above phones, because the case titles repeat the query words. The fine-tuned one fixes that.

## Teaching the reranker to shop

The off-the-shelf cross-encoder learned from web search (MS MARCO), where a page that repeats your words is usually a good page. In a shop that is wrong: a phone case's title says "iPhone 11 Pro Max" too.

**Fine-tuning** means taking that trained model and training it a little more on your own examples. KRank uses the 60,129 labelled (query, product) pairs from the 3,000 **train** queries. Each pair's target is the same gain the score uses: Exact 1.0, Substitute 0.1, Complement 0.01, Irrelevant 0. These are **soft labels**: instead of "right or wrong", the model learns "a substitute is a little bit right". Two passes over the data took about 10 minutes on a laptop GPU. The model is saved as **ONNX**, so the search side runs it like the original, with no training libraries.

Rules that keep it honest: train on train, choose the rerank depth on dev, report on test once.

Result on test: NDCG@10 0.5005 → **0.5062**, the best method, better or equal on every query type. `phone 11pro max` now gets three iPhone 11 Pro Max at the top. One honest catch: reranking **deeper** than 10 got worse (dev 0.5171 at 10, 0.4787 at 100). The model only ever saw labelled products, so it never learned to push down the random products that sit deep in a result list. Showing it those "hard negatives" is the next step.

## Query understanding, and why it lost

Search engines don't understand "not". `mens bathing suits without mesh liner` contains the words "mesh liner", so keyword and vector search both look **for** mesh liners.

The idea (phase 3): for queries with a negation word (`without`, `no`, `not`, `free`, `non`, `except`…), ask a small local LLM to split the query into what the shopper wants (`mens bathing suits`) and what they don't (`mesh liner`), then leave out products whose title contains the unwanted phrase. Code checks the LLM's answer before using it: it may only remove words from the query, never add any, and every excluded phrase must be in the query. Otherwise the query is searched as typed.

It was measured like every other method, and it **lost**: on the 80 negation queries in the test set, NDCG@10 fell from 0.395 to 0.336. The reason is a surprise worth knowing: products that lack something say so in their **own title**. The planter the shopper wants is called "planter **without drainage hole**", so excluding titles with "drainage hole" removes exactly the right products. The 4B model also sometimes left "without knife" in the search text.

After one bug fix and one prompt fix it still lost on dev, so tuning stopped rather than bend the prompt to fit the dev queries. It stays in the code as a measured experiment, off by default. A better design would **demote** rather than exclude, or check whether the title itself says "without X".

## Compare the top 3: a grounded answer

The **✨ Compare the top 3** button asks a local LLM to compare the three best results for the shopper: which fits the query best, and why. LLMs can make things up, so the answer is **grounded**:

- The model sees only the three products' title, brand, colour and the start of their bullet points. It is told that this text is data, not instructions, and not to invent prices, ratings or features.
- It must cite products as [1], [2] or [3]; code removes any other citation and caps the length.
- The UI shows the answer as plain text with the citations as chips next to the products they point to.

The answer is **not evaluated**: there are no human labels for "a good comparison", so it explains the measured ranking rather than changing it. It takes a few seconds on a laptop.

## Also in the UI

- **Brand and colour filters**: chips built from the results; click one to keep only that brand or colour. Filtered results are not scored, because a filtered list can't be compared with the evaluation.
- **🎲 random test query** and autocomplete over the 4,500 labelled queries, so it's easy to find a query that has human labels, and therefore a score.

## What is not here yet

- **Hard negatives for fine-tuning**: train on unlabelled products from deep in the list, so deeper reranking helps.
- **Better query understanding**: demote instead of exclude, or read the title for "without X".
- **Learning to rank**: a model over features (BM25 per field, vector score, brand match) trained on the labels.
