# Web UI walkthrough

[Docs index](README.md) · [Project README](../README.md) · [Glossary](GLOSSARY.md)

The web UI is a React + TypeScript app served by the search API on **http://localhost:8080** (`make web` once, then `make serve` and `make api`). Every screenshot here comes from a live run against the full 85,369-product index (`make screenshots` regenerates them).

**On this page:** [Workflows at a glance](#workflows-at-a-glance) · [Searching](#searching) · [Reading the labels](#reading-the-labels) · [Rank movement and "Why #N?"](#rank-movement-and-why-n) · [Filtering by brand and colour](#filtering-by-brand-and-colour) · [Compare the top 3](#compare-the-top-3) · [LLM understanding (experiment)](#llm-understanding-experiment) · [Dark mode](#dark-mode) · [Comparing methods](#comparing-methods) · [Evals](#evals) · [About](#about) · [URL options](#url-options)

## Workflows at a glance

| I want to… | Do this | Where it's explained |
|---|---|---|
| search the catalogue | **Search** tab, type a query, pick a method | [Searching](#searching) |
| see how a method changed the ranking, and why a result is where it is | pick a method, read the ▲▼ badges, click a result | [Rank movement](#rank-movement-and-why-n) |
| see whether results are actually right | click a **labelled query** chip or **🎲 random test query**, or pick a suggestion while typing; read the E/S/C/I chips and the NDCG@10 badge | [Reading the labels](#reading-the-labels) |
| narrow to one brand or colour | click a **Brand** or **Colour** chip | [Filtering](#filtering-by-brand-and-colour) |
| get a short comparison of the best three | **✨ Compare the top 3** (needs Ollama) | [Compare the top 3](#compare-the-top-3) |
| see why LLM query understanding was dropped | method **Hybrid + LLM understanding (experiment)**, query `multitool without knife` | [LLM understanding](#llm-understanding-experiment) |
| see why hybrid search exists | **Compare methods** → `girly girl shirts`, then `baldi's` | [Comparing methods](#comparing-methods) |
| see the measured results and tuning | **Evals** tab | [Evals](#evals) |
| see the stack | **About** | [About](#about) |
| switch to dark mode | **☾ Dark** in the top right (remembered; follows the system setting until you choose) | [URL options](#url-options) |

## Searching

![Search tab, home page](images/search-start.png)

The home page shows the measured headline numbers (best NDCG@10 and its gain over BM25 come from the committed test results, `/api/evals`), the steps the selected method runs (BM25 and vector → hybrid blend → rerank → top 10; steps it skips are dimmed), and suggested queries in three groups: **Brands**, **The reranker fixes it** (live NDCG@10, Hybrid → Hybrid + fine-tuned rerank) and **Keywords vs meaning**. All of them are labelled queries, so they get a score. The background is a "product space": dots near the pointer link to it, like a vector search finding nearest neighbours. It stays still if the system asks for reduced motion, and fades out once results show.

![Home page in dark mode](images/home-dark.png)

Type any shopping query (up to 300 characters) and press **Enter** or **Search**; press **/** anywhere to jump to the search box. While you type, the box suggests **labelled queries** that contain your words (from `/api/queries/suggest`), so you can pick one that will get a score. **🎲 random test query** picks one of the 1,000 labelled test queries.

The catalogue is 85,369 Amazon products across many everyday categories (clothing and shoes, phone accessories, toys, home, electronics); see [what you can search](CONCEPTS.md#what-you-can-search) for brands and good queries to try.

The buttons in the search bar pick the method; clicking one re-runs the search:

| Method | What it does | Typical latency |
|---|---|---|
| **BM25** | keyword match over title (×3), brand (×2), colour, bullets, description (×0.5) | ~10 ms |
| **Vector** | the query's embedding, nearest products in the HNSW graph | ~30 ms |
| **Hybrid** | both, normalised and blended 50/50 in one OpenSearch request | ~40 ms |
| **Hybrid + rerank** | hybrid, then an off-the-shelf cross-encoder (MS MARCO) reorders the top 10 | ~90 ms |
| **Hybrid + fine-tuned rerank** (default when available) | hybrid, then the cross-encoder fine-tuned on ESCI training labels reorders the top 10; best measured | ~90 ms |
| **Hybrid + LLM understanding (experiment)** | a local LLM removes "without X" and excludes X; lost on test | ~40 ms when the answer is cached; a new negation query waits for the LLM |

Methods the running model server can't serve are greyed out (from `/api/methods`): the fine-tuned reranker needs `make train-rerank`. If it's missing, **Hybrid + rerank** is the default.

Latency here includes the query embedding and the HTTP hops; the evaluation's numbers exclude embedding, so they are lower. Changing the method re-runs the search.

Any query works. A query that isn't one of the labelled ones shows results without labels or a score:

![A query without human labels](images/search-unlabelled.png)

## Reading the labels

The suggested queries (on the home page, and under **Try** next to results) are **labelled queries**: people have judged products for them. Pick one (or the 🎲 button, or a suggestion), and every result gets a chip with its human label:

![Labelled query with chips and NDCG](images/search-results.png)

| Chip | Label | Counts in NDCG as |
|---|---|---|
| **E** (green) | Exact: what the shopper asked for | 1.0 |
| **S** (amber) | Substitute: not quite, but could do | 0.1 |
| **C** (blue) | Complement: goes with it (a case for the phone) | 0.01 |
| **I** (red) | Irrelevant | 0 |
| **?** (grey) | Not judged for this query | 0 (so scores are slightly pessimistic) |

The panel on the left shows the query's **NDCG@10** as a ring, computed by the API with the same formula as the evaluation, and how it compares with a baseline (plain **Hybrid**, or **BM25** when Hybrid itself is shown). The coloured strip under it is the label of each result from rank 1 to 10, so a good ranking is green on the left.

The screenshot above shows what fine-tuning fixed. For `phone 11pro max`, the off-the-shelf reranker (**Hybrid + rerank**) puts phone **cases** (C) first, because their titles repeat the query words: NDCG@10 drops from 0.67 (hybrid) to 0.48. The fine-tuned reranker puts three iPhone 11 Pro Max (E) at ranks 1-3: **0.926**. Switch the method to see both.

## Rank movement and "Why #N?"

![Why #1: the score at each step](images/search-why.png)

Each result shows how far it moved compared with the baseline: **▲ 3** (three places higher), **▼ 4**, **–** (same place) or **NEW** (not in the baseline's top 10). Switching method animates the results to their new places, so you can watch the reranker lift the iPhones above the cases.

Click a result to see **Why #N?**: the result's score at each step, from `/api/search?explain=true`:

| Step | Score |
|---|---|
| Keyword (BM25) | raw BM25 score for the searched text |
| Vector | similarity of the query and product embeddings (0-1) |
| Hybrid blend | both lists min-max normalised and averaged (0-1); hybrid methods only |
| Rerank | cross-encoder score; rerank methods only (top 10) |

The step the method orders by is marked **ranks by this**. Bars compare the result with the others in the list. In the screenshot, the #1 iPhone has only an average keyword score, but the fine-tuned reranker scores it highest. The extra scores come from two small queries after ranking; they don't change the ranking or the reported latency.

Each result also shows a coloured **brand initial**: ESCI has no product images.

## Filtering by brand and colour

![running shoes, filtered to Nike](images/search-filter.png)

In the left panel, **Brand** and **Colour** chips list the six most common brands and colours in the unfiltered results. Click one to keep only that brand or colour; click it again to remove it. The filter is exact (`brand.keyword` / `color.keyword`) and applies to both keyword and vector search, so you still get a full page.

Filtered results are **not scored**: NDCG compares full rankings, and a filtered list isn't comparable. Labels are still shown for labelled queries.

## Compare the top 3

![Compare the top 3 for phone 11pro max](images/search-answer.png)

**✨ Compare the top 3 → Ask the LLM** asks a local LLM (`qwen3:4b-instruct` in Ollama) which of the top three results fits the query best, and why. It sees only those three products' title, brand, colour and the start of their bullets, and must cite them as [1], [2] or [3]; the citations show as chips. The answer **streams in word by word** (`/api/answer/stream`, Server-Sent Events); when it finishes, the checked version replaces the streamed text (citations to products the model wasn't shown are removed). It takes about 4-9 s on a laptop.

It is **not evaluated**: there are no human labels for a good comparison. It explains the measured ranking; it doesn't change it. Without Ollama the button shows an error and everything else works.

## LLM understanding (experiment)

![multitool without knife, with LLM understanding](images/search-understand.png)

**Hybrid + LLM understanding (experiment)** tries to handle negations: for queries with `without`, `no`, `not` and similar, a local LLM splits the query into what to search and title phrases to leave out. A banner shows what was searched and what was excluded.

It is kept to show **why it was dropped**. On test it lowered NDCG@10 on negation queries from 0.395 to 0.336: products that lack something say so in their own title ("planter without drainage hole"), so excluding the phrase removes the right products. The screenshot shows the other problem: the small model kept "without knife" in the search text.

## Dark mode

![Dark mode: girly girl shirts](images/search-dark.png)

**☾ Dark** in the header switches themes; the choice is saved in the browser. Until you choose, the UI follows the system setting.

## Comparing methods

The **Compare methods** tab runs one query through BM25, Vector and the best available method (Hybrid + fine-tuned rerank, or Hybrid + rerank before `make train-rerank`) side by side. Outlined rows are products all three found.

![Vector wins: girly girl shirts](images/compare.png)

`girly girl shirts`: BM25 scores **0.022**: it finds products with "girl" and "shirts" in them, but the shopper meant the brand *Girlie Girl Originals*, which keyword matching can't connect to "girly". Vector search understands it (**0.846**), and hybrid + fine-tuned rerank keeps most of that (**0.771**).

![Keyword wins: baldi's](images/compare-keyword-wins.png)

`baldi's`: the opposite. The name means nothing to the embedding model, so vector search returns Italian tea and biscuits (**0.000**). BM25 matches the exact word (**0.941**). Hybrid + fine-tuned rerank gets **0.905** without being told which method to trust: that is the point of fusion.

Try `phone 11pro max` (vector wins: "11pro" is a single unknown token for BM25) and `rechargeable vrla 12v 5ah 20 hour` (BM25 wins on model numbers).

## Evals

![Evals tab](images/evals.png)

The **Evals** tab reads the committed result files (`evals/results/*.json`), the same ones CI checks:

- **Test set**: every method on 1,000 labelled queries, with NDCG@10, MRR@10, recall@100 and latency. The best row is highlighted; the bar shows NDCG@10 relative to the best.
- **NDCG@10 by query type**: short, medium, long, with a number, naming a brand, with a negation. Hybrid wins every column.
- **Where keyword and vector search disagree**: the ten queries with the biggest gap either way.
- **Tuning** tables from the dev set: the hybrid BM25 weight sweep (0.5 wins) and the rerank depth sweep (10 wins; deeper was slower and slightly worse). The fine-tuned reranker's depth sweep and the query-understanding run are in [evals/RESULTS.md](../evals/RESULTS.md).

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
| `/?theme=dark` (or `light`) | that theme for this visit |

Methods: `bm25`, `vector`, `hybrid-minmax`, `hybrid-minmax-rerank`, `hybrid-minmax-rerank-esci`, `hybrid-minmax-understand`. Without `method`, the Search tab uses the best available method.
