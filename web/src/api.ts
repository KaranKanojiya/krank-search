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
};

export const METHODS: { id: string; name: string; about: string }[] = [
  { id: "bm25", name: "BM25", about: "keyword match across title, brand, colour, bullets, description" },
  { id: "vector", name: "Vector", about: "nearest neighbours of the query embedding (HNSW)" },
  { id: "hybrid-minmax", name: "Hybrid", about: "BM25 and vector, scores normalised and blended 50/50" },
  { id: "hybrid-minmax-rerank", name: "Hybrid + rerank", about: "hybrid, then a cross-encoder reorders the top 10" },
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

export function search(query: string, method: string, size = 10): Promise<SearchResult> {
  const params = new URLSearchParams({ q: query, method, size: String(size) });
  return getJson<SearchResult>(`/api/search?${params}`);
}

export const methodName = (id: string) => METHODS.find((m) => m.id === id)?.name ?? id;
