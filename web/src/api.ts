export type Label = "E" | "S" | "C" | "I" | "unjudged";

export type Hit = {
  rank: number;
  productId: string;
  score: number;
  title: string;
  brand: string;
  color: string;
  label?: Label;
  /** Per-step scores, when the search was asked to explain (`explain=true`). */
  scores?: { bm25?: number; vector?: number; fused?: number; rerank?: number };
};

export type SearchResult = {
  query: string;
  method: string;
  tookMs: number;
  judgedSplit?: string;
  ndcg10?: number;
  hits: Hit[];
  /** Set by the query-understanding method: what was searched and which title phrases were excluded. */
  understood?: { search: string; exclude: string[] };
};

export type Filters = { brand?: string; color?: string };

export type LabelledQuery = { query: string; split: string; judged: number };

export type Answer = { query: string; method: string; answer: string; products: Hit[]; tookMs: number };

export type Methods = { methods: { id: string; available: boolean }[]; best: string };

export const METHODS: { id: string; name: string; short: string; about: string }[] = [
  { id: "bm25", name: "BM25", short: "BM25", about: "keyword match across title, brand, colour, bullets, description" },
  { id: "vector", name: "Vector", short: "Vector", about: "nearest neighbours of the query embedding (HNSW)" },
  { id: "hybrid-minmax", name: "Hybrid", short: "Hybrid", about: "BM25 and vector, scores normalised and blended 50/50" },
  { id: "hybrid-minmax-rerank", name: "Hybrid + rerank", short: "+ Rerank", about: "hybrid, then an off-the-shelf cross-encoder (MS MARCO) reorders the top 10" },
  { id: "hybrid-minmax-rerank-esci", name: "Hybrid + fine-tuned rerank", short: "+ Fine-tuned", about: "hybrid, then a cross-encoder fine-tuned on 60k ESCI training labels reorders the top 10 (best measured)" },
  { id: "hybrid-minmax-understand", name: "Hybrid + LLM understanding (experiment)", short: "LLM (exp.)", about: "a local LLM removes \"without X\" from the query and X is excluded; it lost on the test set, kept to show why" },
];

export const LABELS: Record<Label, string> = {
  E: "Exact",
  S: "Substitute",
  C: "Complement",
  I: "Irrelevant",
  unjudged: "Not judged",
};

/** Labelled test queries where the methods disagree: good for the Compare tab. */
export const EXAMPLES = [
  "phone 11pro max",
  "girly girl shirts",
  "baldi's",
  "rechargeable vrla 12v 5ah 20 hour",
  "billiards baskets",
  "the natural dvd",
];

export type TryGroup = { icon: string; title: string; about: string; queries: { q: string; note?: string }[] };

/** Search-page suggestions: labelled queries, so each gets a score. Notes are live NDCG@10 measured with the API. */
export const TRY_GROUPS: TryGroup[] = [
  { icon: "👟", title: "Brands", about: "Brand + product type", queries: [
    { q: "nike dri fit shirt" }, { q: "adidas triple black ultraboost" },
    { q: "under armour ball caps for men" }, { q: "apple airpods" },
  ] },
  { icon: "🎯", title: "The reranker fixes it", about: "Hybrid ranks cases or the wrong item first", queries: [
    { q: "phone 11pro max", note: "0.67 → 0.93" }, { q: "under armour ball caps for men", note: "0.37 → 0.58" },
  ] },
  { icon: "⚖️", title: "Keywords vs meaning", about: "Open Compare to see each side win", queries: [
    { q: "baldi's", note: "BM25 wins" }, { q: "nike dri fit shirt", note: "vector wins" },
    { q: "rechargeable vrla 12v 5ah 20 hour" },
  ] },
];

/** The same queries once each, for the sidebar. */
export const TRY_QUERIES = [...new Set(TRY_GROUPS.flatMap((g) => g.queries.map((x) => x.q)))];

export async function getJson<T>(path: string): Promise<T> {
  const r = await fetch(path);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
  return body as T;
}

function withFilters(params: URLSearchParams, filters: Filters) {
  if (filters.brand) params.set("brand", filters.brand);
  if (filters.color) params.set("color", filters.color);
  return params;
}

export function search(query: string, method: string, size = 10, filters: Filters = {}, explain = false): Promise<SearchResult> {
  const params = withFilters(new URLSearchParams({ q: query, method, size: String(size) }), filters);
  if (explain) params.set("explain", "true");
  return getJson<SearchResult>(`/api/search?${params}`);
}

export function answer(query: string, method: string, filters: Filters = {}): Promise<Answer> {
  return getJson<Answer>(`/api/answer?${withFilters(new URLSearchParams({ q: query, method }), filters)}`);
}

export type StreamHandlers = {
  token: (text: string) => void;
  done: (answer: string, tookMs: number) => void;
  error: (message: string) => void;
};

/** "Compare the top 3", streamed over Server-Sent Events. Returns a function that stops the stream. */
export function streamAnswer(query: string, method: string, filters: Filters, on: StreamHandlers): () => void {
  const source = new EventSource(`/api/answer/stream?${withFilters(new URLSearchParams({ q: query, method }), filters)}`);
  let finished = false;
  const stop = () => { finished = true; source.close(); };
  source.addEventListener("token", (e) => on.token(JSON.parse((e as MessageEvent).data).t));
  source.addEventListener("done", (e) => {
    const body = JSON.parse((e as MessageEvent).data);
    stop();
    on.done(body.answer, body.tookMs);
  });
  source.addEventListener("error", (e) => {
    const data = (e as MessageEvent).data;
    if (finished) return;
    stop();
    on.error(data ? JSON.parse(data).error : "the answer stream was interrupted");
  });
  return stop;
}

export const methods = () => getJson<Methods>("/api/methods");

export const randomQuery = (split = "test") => getJson<LabelledQuery>(`/api/queries/random?split=${split}`);

export const suggest = (text: string) =>
  getJson<LabelledQuery[]>(`/api/queries/suggest?${new URLSearchParams({ q: text, limit: "8" })}`);

export const BEST_FALLBACK = "hybrid-minmax-rerank";

export const methodName = (id: string) => METHODS.find((m) => m.id === id)?.name ?? id;
