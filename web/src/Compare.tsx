import { useEffect, useState, type FormEvent } from "react";
import { EXAMPLES, METHODS, search, type SearchResult } from "./api";
import { HitList, Legend, Summary } from "./Results";

export default function Compare({ initialQuery, best }: { initialQuery: string; best: string }) {
  const COLUMNS = ["bm25", "vector", best];
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<Record<string, SearchResult | string>>({});
  const [busy, setBusy] = useState(false);

  const run = async (q: string) => {
    if (!q.trim()) return;
    setBusy(true);
    const settled = await Promise.allSettled(COLUMNS.map((m) => search(q, m, 10)));
    setResults(Object.fromEntries(settled.map((s, i) => [COLUMNS[i], s.status === "fulfilled" ? s.value : String(s.reason?.message ?? s.reason)])));
    setBusy(false);
  };

  useEffect(() => {
    if (initialQuery) run(initialQuery);
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(query);
  };

  // Products every column found: what the methods agree on.
  const ok = COLUMNS.map((m) => results[m]).filter((r): r is SearchResult => typeof r === "object");
  const shared = new Set(ok.length === COLUMNS.length
    ? ok[0].hits.map((h) => h.productId).filter((id) => ok.every((r) => r.hits.some((h) => h.productId === id)))
    : []);
  const judged = ok.some((r) => r.ndcg10 !== undefined);

  return (
    <div className="page wide">
      <form className="searchbar" onSubmit={submit}>
        <input value={query} maxLength={300} placeholder="One query, three methods side by side" onChange={(e) => setQuery(e.target.value)} />
        <button className="primary" disabled={busy || !query.trim()}>{busy ? "Comparing…" : "Compare"}</button>
      </form>
      <div className="examples">
        <span className="muted small">Labelled queries:</span>
        {EXAMPLES.map((q) => (
          <button key={q} className="suggestion" onClick={() => { setQuery(q); run(q); }}>{q}</button>
        ))}
      </div>
      {ok.length > 0 && (
        <p className="muted small">
          Outlined rows were found by all three methods. {judged ? "Chips are the human labels for this query." : "This query has no human labels, so there is no score."}
        </p>
      )}
      <div className="columns">
        {COLUMNS.map((m) => {
          const r = results[m];
          const meta = METHODS.find((x) => x.id === m)!;
          return (
            <div key={m} className="card column">
              <h2>{meta.name}</h2>
              <p className="muted small">{meta.about}</p>
              {typeof r === "string" && <div className="banner error">{r}</div>}
              {typeof r === "object" && (
                <>
                  <Summary result={r} />
                  <HitList hits={r.hits} compact highlight={shared} />
                </>
              )}
            </div>
          );
        })}
      </div>
      {judged && <Legend />}
    </div>
  );
}
