export type Label = "E" | "S" | "C" | "I" | "unjudged";

export type Hit = {
  rank: number;
  productId: string;
  score: number;
  title: string;
  brand: string;
  color: string;
  label?: Label;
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

export const METHODS: { id: string; name: string; about: string }[] = [
  { id: "bm25", name: "BM25", about: "keyword match across title, brand, colour, bullets, description" },
  { id: "vector", name: "Vector", about: "nearest neighbours of the query embedding (HNSW)" },
  { id: "hybrid-minmax", name: "Hybrid", about: "BM25 and vector, scores normalised and blended 50/50" },
  { id: "hybrid-minmax-rerank", name: "Hybrid + rerank", about: "hybrid, then an off-the-shelf cross-encoder (MS MARCO) reorders the top 10" },
  { id: "hybrid-minmax-rerank-esci", name: "Hybrid + fine-tuned rerank", about: "hybrid, then a cross-encoder fine-tuned on 60k ESCI training labels reorders the top 10 (best measured)" },
  { id: "hybrid-minmax-understand", name: "Hybrid + LLM understanding (experiment)", about: "a local LLM removes \"without X\" from the query and X is excluded; it lost on the test set, kept to show why" },
];

export const LABELS: Record<Label, string> = {
  E: "Exact",
  S: "Substitute",
  C: "Complement",
  I: "Irrelevant",
  unjudged: "Not judged",
};

/** Labelled test queries where the methods disagree: good for seeing what each one is good at. */
export const EXAMPLES = [
  "phone 11pro max",
  "girly girl shirts",
  "baldi's",
  "rechargeable vrla 12v 5ah 20 hour",
  "billiards baskets",
  "the natural dvd",
];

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

export function search(query: string, method: string, size = 10, filters: Filters = {}): Promise<SearchResult> {
  const params = withFilters(new URLSearchParams({ q: query, method, size: String(size) }), filters);
  return getJson<SearchResult>(`/api/search?${params}`);
}

export function answer(query: string, method: string, filters: Filters = {}): Promise<Answer> {
  return getJson<Answer>(`/api/answer?${withFilters(new URLSearchParams({ q: query, method }), filters)}`);
}

export const methods = () => getJson<Methods>("/api/methods");

export const randomQuery = (split = "test") => getJson<LabelledQuery>(`/api/queries/random?split=${split}`);

export const suggest = (text: string) =>
  getJson<LabelledQuery[]>(`/api/queries/suggest?${new URLSearchParams({ q: text, limit: "8" })}`);

export const BEST_FALLBACK = "hybrid-minmax-rerank";

export const methodName = (id: string) => METHODS.find((m) => m.id === id)?.name ?? id;
