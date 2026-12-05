import { useEffect, useState, type FormEvent } from "react";
import {
  answer as getAnswer, EXAMPLES, METHODS, randomQuery, search, suggest,
  type Answer, type Filters, type LabelledQuery, type SearchResult,
} from "./api";
import { HitList, Legend, Summary } from "./Results";

type Props = { initialQuery: string; initialMethod: string; available: Set<string> | null };

/** Brands and colours in the unfiltered results, most common first: the facet chips. */
function facets(result: SearchResult | null, key: "brand" | "color"): string[] {
  const counts = new Map<string, number>();
  for (const h of result?.hits ?? []) if (h[key]) counts.set(h[key], (counts.get(h[key]) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([v]) => v);
}

/** Shows "[2]" citations as chips; React escapes the text, so model output is never HTML. */
function Cited({ text }: { text: string }) {
  return <p className="answer-text">{text.split(/(\[\d])/).map((part, i) =>
    /^\[\d]$/.test(part) ? <span key={i} className="cite">{part.slice(1, -1)}</span> : part)}</p>;
}

export default function Search({ initialQuery, initialMethod, available }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [method, setMethod] = useState(initialMethod);
  const [filters, setFilters] = useState<Filters>({});
  const [result, setResult] = useState<SearchResult | null>(null);
  const [unfiltered, setUnfiltered] = useState<SearchResult | null>(null);
  const [hints, setHints] = useState<LabelledQuery[]>([]);
  const [answer, setAnswer] = useState<Answer | string | null>(null);
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (q: string, m: string, f: Filters = {}) => {
    if (!q.trim()) return;
    setBusy(true);
    setError(null);
    setAnswer(null);
    setFilters(f);
    try {
      const r = await search(q, m, 10, f);
      setResult(r);
      if (!f.brand && !f.color) setUnfiltered(r);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (initialQuery) run(initialQuery, initialMethod);
  }, []);

  // Suggestions from the 4,500 labelled queries, so a typed query can be scored.
  useEffect(() => {
    if (query.trim().length < 2) return setHints([]);
    const t = setTimeout(() => suggest(query).then(setHints).catch(() => setHints([])), 200);
    return () => clearTimeout(t);
  }, [query]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(query, method);
  };

  const random = async () => {
    try {
      const q = await randomQuery("test");
      setQuery(q.query);
      run(q.query, method);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const compare = async () => {
    setThinking(true);
    try {
      setAnswer(await getAnswer(query, method, filters));
    } catch (e) {
      setAnswer((e as Error).message);
    } finally {
      setThinking(false);
    }
  };

  const toggle = (key: keyof Filters, value: string) =>
    run(query, method, { ...filters, [key]: filters[key] === value ? undefined : value });

  const brands = facets(unfiltered, "brand");
  const colors = facets(unfiltered, "color");
  const filtered = Boolean(filters.brand || filters.color);

  return (
    <div className="page">
      <form className="searchbar" onSubmit={submit}>
        <input value={query} maxLength={300} placeholder="Search 85,369 products, e.g. insulated water bottle"
          list="labelled-queries" onChange={(e) => setQuery(e.target.value)} autoFocus />
        <datalist id="labelled-queries">
          {hints.map((h) => <option key={h.query} value={h.query}>{`labelled ${h.split} query`}</option>)}
        </datalist>
        <select value={method} onChange={(e) => { setMethod(e.target.value); run(query, e.target.value, filters); }}>
          {METHODS.map((m) => (
            <option key={m.id} value={m.id} disabled={available !== null && !available.has(m.id)}>
              {m.name}{available !== null && !available.has(m.id) ? " (not available)" : ""}
            </option>
          ))}
        </select>
        <button className="primary" disabled={busy || !query.trim()}>{busy ? "Searching…" : "Search"}</button>
      </form>
      <div className="examples">
        <span className="muted small">Labelled queries:</span>
        {EXAMPLES.map((q) => (
          <button key={q} className="suggestion" onClick={() => { setQuery(q); run(q, method); }}>{q}</button>
        ))}
        <button className="suggestion" title="A random query from the 1,000 labelled test queries" onClick={random}>
          🎲 random test query
        </button>
      </div>
      <p className="muted small method-about">{METHODS.find((m) => m.id === method)?.about}</p>
      {error && <div className="banner error">{error}</div>}
      {result?.understood && (
        <div className="banner small">
          LLM understanding: searched <b>{result.understood.search}</b>
          {result.understood.exclude.length > 0
            ? <> and left out titles containing {result.understood.exclude.map((x) => <code key={x}> {x}</code>)}</>
            : " with nothing excluded"}
        </div>
      )}
      {(brands.length > 1 || colors.length > 1 || filtered) && (
        <div className="facets">
          {[["brand", brands], ["color", colors]].map(([key, values]) => (values as string[]).length > 0 && (
            <div key={key as string} className="facet-row">
              <span className="muted small">{key === "brand" ? "Brand" : "Colour"}:</span>
              {(values as string[]).map((v) => (
                <button key={v} className={filters[key as keyof Filters] === v ? "suggestion active" : "suggestion"}
                  onClick={() => toggle(key as keyof Filters, v)}>{v}</button>
              ))}
            </div>
          ))}
        </div>
      )}
      {result && (
        <div className="card">
          <div className="card-head">
            <Summary result={result} />
            <button className="ghost" disabled={thinking || result.hits.length === 0} onClick={compare}
              title="A local LLM compares the top 3 results, using only their text">
              {thinking ? "Comparing…" : "✨ Compare the top 3"}
            </button>
          </div>
          {filtered && <p className="muted small">Filtered results are not scored: NDCG compares full rankings.</p>}
          {answer && (
            <div className="answer">
              {typeof answer === "string" ? <div className="banner error">{answer}</div> : (
                <>
                  <Cited text={answer.answer} />
                  <p className="muted small">
                    Local LLM, grounded only on the top 3 below · {(answer.tookMs / 1000).toFixed(1)} s · not evaluated
                  </p>
                </>
              )}
            </div>
          )}
          <HitList hits={result.hits} />
          {result.ndcg10 !== undefined && <Legend />}
        </div>
      )}
    </div>
  );
}
