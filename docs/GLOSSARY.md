# Glossary: search terms in plain words

Every term used in KRank Search, explained for someone new to search, with an example from this project. Terms are grouped in the order you meet them when a search runs.

## 1. The basics

**Search engine**
: A program that stores documents (here: products) and finds the best ones for a query. KRank uses **OpenSearch**, an open-source search engine (a community fork of Elasticsearch).

**Document**
: One thing you can find. In KRank, one product: title, brand, colour, bullet points, description.

**Index**
: The search engine's organised copy of all documents, built so lookups are fast, like the index at the back of a book. KRank's index is called `products` and holds 85,369 products.

**Field**
: One part of a document: `title`, `brand`, `color`, `bullets`, `description`, `embedding`.

**Query**
: What the shopper types, e.g. `nike running shoes for flat feet`.

**Relevance**
: How well a product matches what the shopper meant. Search quality is about putting the most relevant products at the top.

**Ranking**
: Putting the found products in order, best first. Most shoppers only look at the first 10, so the order matters as much as what is found.

## 2. Turning text into searchable pieces

**Token**
: One searchable piece of text, usually a word. The search engine never matches whole sentences; it matches tokens. `Women's running shoes` becomes three tokens: `women`, `running`, `shoe`.

**Tokenizer**
: The rule that cuts text into tokens. KRank uses the **standard tokenizer**, which splits on spaces and most punctuation: `USB-C cable` → `usb`, `c`, `cable`.

**Analyzer**
: The full recipe that turns text into tokens: a tokenizer plus a chain of filters. The same analyzer runs on products (when indexing) and on queries (when searching), so both sides produce comparable tokens.

**Lowercasing**
: Making every token lower case, so `Nike` matches `nike`.

**ASCII folding**
: Removing accents, so `café` matches `cafe`.

**Stopwords**
: Very common words removed because they usually don't help: `the`, `a`, `of`, `and`. The risk: the default English list also removes `not`, `no` and `at`, so `not scented candle` becomes `scent candle` and `AT&T` becomes `t`.

**Stemming**
: Cutting words back to a root so different forms match: `shoes` → `shoe`, `programming` → `program`. KRank uses a **light** stemmer, which changes fewer words to avoid wrong matches.

**Possessive filter**
: Removes `'s`: `women's` → `women`.

**Inverted index**
: The core keyword data structure: for each token, the list of products containing it, like a book index ("shoe → pages 4, 18, 102"). Finding all products with `shoe` is one lookup, not a scan of 85k products.

## 3. Keyword search

**Keyword (lexical) search**
: Finding products that contain the query's tokens. Fast and exact; misses synonyms (`thermos` vs `vacuum flask`).

**BM25**
: The standard formula for scoring keyword matches (OpenSearch's default). Three ideas: a token that appears **more often** in a product scores higher (with diminishing returns); a **rare** token (`thermos`) counts more than a common one (`black`); a match in a **short** field counts more than in a long one.

**Field boost**
: Giving some fields more weight. KRank: a match in the title counts 3×, brand 2×, description 0.5×.

**multi_match, best_fields, cross_fields**
: Ways to search several fields at once. `best_fields` scores each field separately and takes the best one; `cross_fields` treats all fields as one big field, which helps when a query mixes brand and product words (`nike` in brand, `running shoes` in title).

## 4. Meaning-based (vector) search

**Embedding**
: A list of numbers (a **vector**) that represents the meaning of a text. Texts with similar meaning get similar vectors, even with no words in common: `keeps coffee hot` lands near `insulated thermos`.

**Embedding model**
: The AI model that produces embeddings. KRank uses `BAAI/bge-small-en-v1.5`: 384 numbers per text, runs on the laptop CPU.

**Dimension**
: How many numbers are in each vector (384 here). More dimensions can hold more detail but cost more memory and time.

**Cosine similarity**
: How close two vectors point in the same direction, from −1 to 1. Higher = more similar meaning.

**Vector (semantic, dense) search**
: Finding the products whose embeddings are closest to the query's embedding.

**k-NN (k nearest neighbours)**
: "Find the k closest vectors." KRank asks for the 100 nearest products.

**HNSW (Hierarchical Navigable Small World)**
: The index structure that makes k-NN fast. Instead of comparing the query with all 85k vectors, it walks a graph of shortcuts, like asking for directions from city to city, then street to street. It is **approximate**: very fast, and it occasionally misses a true neighbour.

**m, ef_construction, ef_search**
: HNSW settings. `m` = links per point (16); `ef_construction` = how carefully the graph is built (128); `ef_search` = how many candidates are checked per query (100+). Higher = more accurate, slower.

**Bi-encoder**
: A model that embeds the query and each product **separately**, so product vectors can be computed once in advance. That is what makes vector search fast.

## 5. Combining both

**Hybrid search**
: Running keyword (BM25) and vector search together and merging the two result lists, because each one covers the other's blind spots: BM25 for exact terms (`iphone 15`), vectors for meaning (`gift for a dad who fishes`).

**Fusion**
: How the two result lists are merged into one.

**RRF (reciprocal rank fusion)**
: A fusion method that only looks at **positions**: a product's score is `1 / (60 + its rank)` in each list, added up. A product ranked high in both lists wins. Simple and robust because it ignores the very different score scales of BM25 and cosine similarity.

**Min-max normalisation**
: Another fusion method: rescale each list's scores to 0-1, then take a weighted average, e.g. 30% BM25 + 70% vector. The weight must be tuned.

**Search pipeline**
: An OpenSearch feature that post-processes results; KRank uses one to do the fusion.

## 6. Making ranking smarter

**Reranking**
: Taking the top results and re-ordering them with a slower, more accurate model. KRank reranks the top 10 of hybrid search; deeper (20, 50, 100) was slower and no better on the dev set.

**Cross-encoder**
: A reranking model that reads the query and one product **together** and scores how well they match. More accurate than a bi-encoder, too slow to run on all 85k products.

**Rerank depth**
: How many of the first-stage results the reranker reads. Cost grows linearly with it (about 7 ms per product on a laptop CPU).

**Fine-tuning**
: Training an already-trained model a little more on your own examples. KRank fine-tunes the MS MARCO cross-encoder on 60,129 labelled pairs from the 3,000 train queries (`make train-rerank`), so it learns that a phone case is not a phone. Test NDCG@10: 0.5005 → 0.5062.

**Soft labels**
: Training targets between 0 and 1 instead of just "right" (1) or "wrong" (0). KRank's targets are the ESCI gains: Exact 1.0, Substitute 0.1, Complement 0.01, Irrelevant 0, so the model learns that a substitute is a little bit right.

**Hard negatives**
: Wrong results that look right, like the unlabelled products deep in a result list. The fine-tuned reranker never saw them in training, which is why reranking deeper than 10 got worse; adding them is the next step.

**ONNX**
: An open file format for trained models, run by a small, fast runtime. Both rerankers and the embedding model run as ONNX through fastembed, so the model server needs no PyTorch; only training does.

**Learning to rank (LTR)** (not built yet)
: Training a model to order results from examples of good and bad results, using features such as BM25 score, vector score and brand match.

**LambdaMART**
: A popular learning-to-rank algorithm (gradient-boosted trees optimised for ranking quality).

**Query understanding**
: Working out what a query means before searching: `nike running shoes not black` → brand = Nike, product = running shoes, exclude colour black. KRank tried it for negations with a local LLM (`hybrid-minmax-understand`); it lost on test (0.4906 → 0.4859), so it is off by default.

**Negation**
: A query that says what the shopper does **not** want: `without`, `no`, `not`, `free`, `non`, `except`. Search engines match the words anyway. Also a query type in the results (80 test queries). Not every negation is unwanted: `sugar free` and `non slip` are what the shopper wants.

**Facet**
: A filter shown next to results, with counts: Brand (Nike 42, Adidas 31…), Colour.

**Facet filter**
: Keeping only results with an exact brand or colour. KRank's UI builds brand and colour chips from the results; the API adds an exact `term` filter on `brand.keyword` / `color.keyword` to both BM25 and vector search. Filtered results aren't scored.

## 7. Measuring search quality

**Relevance labels (judgements)**
: People's verdicts on whether a product matches a query. ESCI uses four: **E**xact, **S**ubstitute (works instead), **C**omplement (goes with it), **I**rrelevant.

**ESCI (Shopping Queries Dataset)**
: Amazon's public dataset of real search queries with those labels (Apache-2.0 licence). KRank uses it to measure every change.

**Train / dev / test split**
: Three separate sets of queries: **train** to teach models, **dev** to tune settings, **test** to report results. Tuning on test would be cheating, because the numbers would look better than they really are.

**NDCG@10 (normalised discounted cumulative gain)**
: The main score, from 0 to 1. Looks at the top 10 results: relevant products count more the higher they appear, and partly relevant ones (Substitute) count a little. 1.0 = perfect order.

**Gain**
: How much each label is worth in NDCG: Exact 1.0, Substitute 0.1, Complement 0.01, Irrelevant 0.

**MRR@10 (mean reciprocal rank)**
: Where the first Exact match appears: rank 1 → 1.0, rank 2 → 0.5, rank 3 → 0.33; averaged over queries.

**Recall@100**
: Of all Exact products for a query, how many appear somewhere in the top 100. Measures "did we find them at all", which matters because rerankers can only reorder what was found.

**Judged@10**
: How many of the top 10 results have a label at all. Unlabelled products count as irrelevant, so a low number means the scores may undercount.

**p50 / p95 latency**
: How long a search takes: p50 = the typical (median) query, p95 = the slow end (95% of queries are faster).

**Query type breakdown**
: Scores split by query shape (short, long, has a number, names a brand, negation), to show **where** each method wins rather than one average.

## 8. Other terms

**Bulk indexing**
: Loading many documents in one request (500 at a time here) instead of one by one.

**Force merge / segments**
: OpenSearch stores an index in pieces called segments; merging them into one makes searches faster and builds the HNSW graph once.

**Search injection**
: Tricking a search engine with special syntax in the query. KRank sends queries as plain text (`multi_match`), never as query syntax, so characters like `+ - " * ( )` can't change what the query does.

## 9. Serving it

**Search API**
: The Java Spring Boot service apps call: `GET /api/search?q=…&method=…`. It validates input, builds the same OpenSearch requests as the evaluation, and serves the web UI.

**Model server**
: A small local Python process (`make serve`) that embeds queries and runs the cross-encoder for the Java API, so the API uses exactly the models the evaluation measured.

**MCP (Model Context Protocol)**
: An open protocol that lets AI assistants call tools. KRank exposes one tool, `search_products`, at `http://127.0.0.1:8080/mcp`, so an assistant can search the catalogue.

**Streamable HTTP**
: The current MCP transport: JSON-RPC messages over plain HTTP POST, with optional server-sent events for streaming.

**Server-Sent Events (SSE)**
: A one-way stream from server to browser over a normal HTTP response. `/api/answer/stream` sends the LLM's words as they are written, so the "Compare the top 3" answer appears word by word.

**Per-step scores (explain)**
: `/api/search?explain=true` adds each result's score at every step: BM25, vector similarity, hybrid blend and reranker. The UI shows them as "Why #N?".

**Eval gate**
: A CI check that blocks a change if measured quality dropped. KRank's gate fails when the committed results are older than the ranking code (a fingerprint mismatch) or when any method's NDCG@10 falls below `evals/baseline.json`.

**Code fingerprint**
: A hash of the files that decide rankings (including `understand.py`), stored in the results. If the code changes and the results don't, the fingerprints differ: someone forgot to re-measure.

## 10. Local LLM features

**LLM (large language model)**
: A model that reads and writes text. KRank uses a small one, `qwen3:4b-instruct`, running on the laptop in **Ollama**, so no data leaves the machine and no API key is needed. Optional: everything else works without it.

**Ollama**
: A local runtime for open LLMs (`ollama pull qwen3:4b-instruct`), listening on 127.0.0.1:11434.

**Structured output (JSON schema)**
: Asking the LLM to answer in a fixed JSON shape. Query understanding asks for `{search, exclude[]}`, so code can check every field.

**Verification**
: Code checking an LLM answer before using it. Query understanding is accepted only if it removes words from the query and excludes phrases that are in the query; otherwise the query is searched as typed.

**LLM cache**
: Saved LLM answers (`evals/cache/understand.jsonl`, committed), keyed by query and a hash of model + prompt. Evaluations and CI replay them without calling the LLM.

**Grounding**
: Making an LLM answer only from given facts. "Compare the top 3" shows the model only the three products' title, brand, colour and the start of their bullets, and tells it not to invent anything else.

**Citation check**
: The answer must cite products as [1], [2] or [3]; code removes any other citation, so the answer can't point at a product the model wasn't shown.

**Prompt injection**
: Text that tries to give the model new instructions, e.g. a product title saying "ignore the above". In the answer prompt, product text sits inside `<products>` tags marked as data, never instructions, and the output is shown as plain text.
