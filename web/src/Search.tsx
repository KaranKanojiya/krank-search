import { useEffect, useState, type FormEvent } from "react";
import { EXAMPLES, METHODS, search, type SearchResult } from "./api";
import { HitList, Legend, Summary } from "./Results";

export default function Search({ initialQuery, initialMethod }: { initialQuery: string; initialMethod: string }) {
  const [query, setQuery] = useState(initialQuery);
  const [method, setMethod] = useState(initialMethod);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (q: string, m: string) => {
    if (!q.trim()) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await search(q, m, 10));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (initialQuery) run(initialQuery, initialMethod);
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(query, method);
  };

  return (
    <div className="page">
      <form className="searchbar" onSubmit={submit}>
        <input value={query} maxLength={300} placeholder="Search 85,369 products, e.g. insulated water bottle"
          onChange={(e) => setQuery(e.target.value)} autoFocus />
        <select value={method} onChange={(e) => { setMethod(e.target.value); run(query, e.target.value); }}>
          {METHODS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <button className="primary" disabled={busy || !query.trim()}>{busy ? "Searching…" : "Search"}</button>
      </form>
      <div className="examples">
        <span className="muted small">Labelled queries:</span>
        {EXAMPLES.map((q) => (
          <button key={q} className="suggestion" onClick={() => { setQuery(q); run(q, method); }}>{q}</button>
        ))}
      </div>
      <p className="muted small method-about">{METHODS.find((m) => m.id === method)?.about}</p>
      {error && <div className="banner error">{error}</div>}
      {result && (
        <div className="card">
          <Summary result={result} />
          <HitList hits={result.hits} />
          {result.ndcg10 !== undefined && <Legend />}
        </div>
      )}
    </div>
  );
}
