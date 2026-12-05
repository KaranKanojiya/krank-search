import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  METHODS, TRY_QUERIES, methodName, randomQuery, search, streamAnswer, suggest,
  type Filters, type LabelledQuery, type SearchResult,
} from "./api";
import Background from "./Background";
import { HomeIntro, Pipeline, TryGroups } from "./Home";
import { HitList, Legend, type Move } from "./Results";

type Props = { initialQuery: string; initialMethod: string; available: Set<string> | null };
type AnswerState = { text: string; done: boolean; error?: string; tookMs?: number };

/** Brands and colours in the unfiltered results, most common first: the facet chips. */
function facets(result: SearchResult | null, key: "brand" | "color"): string[] {
  const counts = new Map<string, number>();
  for (const h of result?.hits ?? []) if (h[key]) counts.set(h[key], (counts.get(h[key]) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([v]) => v);
}

/** What each result's rank changed by, against the baseline method's top 10. */
function movesAgainst(result: SearchResult, baseline: SearchResult | null): Map<string, Move> | undefined {
  if (!baseline) return undefined;
  const was = new Map(baseline.hits.map((h) => [h.productId, h.rank]));
  return new Map(result.hits.map((h) => {
    const before = was.get(h.productId);
    return [h.productId, before === undefined ? "new" : before - h.rank];
  }));
}

/** The method this one is compared against: plain hybrid, or BM25 when hybrid itself is shown. */
const baselineOf = (method: string) => (method === "hybrid-minmax" ? "bm25" : "hybrid-minmax");

const rankedBy = (method: string) =>
  method === "bm25" ? "bm25" : method === "vector" ? "vector" : method.includes("rerank") ? "rerank" : "fused";

/** On the home page, the placeholder types out example queries. */
function useTypedPlaceholder(enabled: boolean): string {
  const fallback = "Search 85,369 products, e.g. insulated water bottle";
  const [text, setText] = useState(fallback);
  useEffect(() => {
    if (!enabled || matchMedia("(prefers-reduced-motion: reduce)").matches) return setText(fallback);
    let q = 0, i = 0, pause = 0;
    const t = setInterval(() => {
      if (pause > 0) { pause--; return; }
      const word = TRY_QUERIES[q % TRY_QUERIES.length];
      i++;
      setText(`Try: ${word.slice(0, i)}`);
      if (i >= word.length) { pause = 25; i = 0; q++; }
    }, 70);
    return () => clearInterval(t);
  }, [enabled]);
  return text;
}

/** Shows "[2]" citations as chips; React escapes the text, so model output is never HTML. */
function Cited({ text }: { text: string }) {
  return <>{text.split(/(\[\d])/).map((part, i) =>
    /^\[\d]$/.test(part) ? <span key={i} className="cite">{part.slice(1, -1)}</span> : part)}</>;
}

function Ring({ value }: { value: number }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <svg className="ring" width="84" height="84" viewBox="0 0 84 84" aria-hidden>
      <defs>
        <linearGradient id="ring-grad">
          <stop offset="0" style={{ stopColor: "var(--ring-a)" }} /><stop offset="1" style={{ stopColor: "var(--ring-b)" }} />
        </linearGradient>
      </defs>
      <circle cx="42" cy="42" r={r} className="ring-track" />
      <circle cx="42" cy="42" r={r} className="ring-value" strokeDasharray={`${c * value} ${c}`} />
    </svg>
  );
}

export default function Search({ initialQuery, initialMethod, available }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [method, setMethod] = useState(initialMethod);
  const [filters, setFilters] = useState<Filters>({});
  const [result, setResult] = useState<SearchResult | null>(null);
  const [baseline, setBaseline] = useState<SearchResult | null>(null);
  const [unfiltered, setUnfiltered] = useState<SearchResult | null>(null);
  const [hints, setHints] = useState<LabelledQuery[]>([]);
  const [answer, setAnswer] = useState<AnswerState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const stopStream = useRef<(() => void) | null>(null);

  const run = async (q: string, m: string, f: Filters = {}) => {
    if (!q.trim()) return;
    stopStream.current?.();
    setBusy(true);
    setError(null);
    setAnswer(null);
    setFilters(f);
    try {
      const [r, b] = await Promise.all([
        search(q, m, 10, f, true),
        search(q, baselineOf(m), 10, f).catch(() => null),
      ]);
      setResult(r);
      setBaseline(b);
      if (!f.brand && !f.color) setUnfiltered(r);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (initialQuery) run(initialQuery, initialMethod);
    // "/" focuses the search box, as on most search sites.
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      if (e.key === "/" && !typing) { e.preventDefault(); input.current?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); stopStream.current?.(); };
  }, []);

  // Suggestions from the 4,500 labelled queries, so a typed query can be scored.
  useEffect(() => {
    if (query.trim().length < 2) return setHints([]);
    const t = setTimeout(() => suggest(query).then(setHints).catch(() => setHints([])), 200);
    return () => clearTimeout(t);
  }, [query]);

  const submit = (e: FormEvent) => { e.preventDefault(); run(query, method, filters); };
  const pick = (q: string) => { setQuery(q); run(q, method); };

  const random = async () => {
    try { pick((await randomQuery("test")).query); } catch (e) { setError((e as Error).message); }
  };

  const compare = () => {
    stopStream.current?.();
    setAnswer({ text: "", done: false });
    stopStream.current = streamAnswer(result?.query ?? query, method, filters, {
      token: (t) => setAnswer((a) => (a ? { ...a, text: a.text + t } : a)),
      done: (text, tookMs) => setAnswer({ text, done: true, tookMs }),
      error: (message) => setAnswer((a) => ({ text: a?.text ?? "", done: true, error: message })),
    });
  };

  const toggle = (key: keyof Filters, value: string) =>
    run(query, method, { ...filters, [key]: filters[key] === value ? undefined : value });

  const brands = facets(unfiltered, "brand");
  const colors = facets(unfiltered, "color");
  const filtered = Boolean(filters.brand || filters.color);
  const about = METHODS.find((m) => m.id === method)?.about;
  const delta = result?.ndcg10 !== undefined && baseline?.ndcg10 !== undefined ? result.ndcg10 - baseline.ndcg10 : undefined;
  const moves = result ? movesAgainst(result, baseline) : undefined;
  const streaming = answer !== null && !answer.done;
  const home = !result;
  const placeholder = useTypedPlaceholder(home && !query);

  return (
    <div className={home ? "page wide-ish home" : "page wide-ish"}>
      <Background active={home} />
      {home && <HomeIntro />}
      <form className="hero" onSubmit={submit}>
        <input ref={input} value={query} maxLength={300} placeholder={placeholder}
          list="labelled-queries" onChange={(e) => setQuery(e.target.value)} autoFocus aria-label="Search query" />
        <datalist id="labelled-queries">
          {hints.map((h) => <option key={h.query} value={h.query}>{`labelled ${h.split} query`}</option>)}
        </datalist>
        <kbd title="Press / to search">/</kbd>
        <div className="segmented" role="radiogroup" aria-label="Search method">
          {METHODS.map((m) => {
            const off = available !== null && !available.has(m.id);
            return (
              <button key={m.id} type="button" role="radio" aria-checked={m.id === method} disabled={off}
                className={m.id === method ? "on" : ""} title={off ? `${m.name}: not available` : `${m.name}: ${m.about}`}
                onClick={() => { setMethod(m.id); run(query, m.id, filters); }}>
                {m.short}
              </button>
            );
          })}
        </div>
        <button className="primary" disabled={busy || !query.trim()}>{busy ? "…" : "Search"}</button>
      </form>
      <p className="muted small method-about"><b>{methodName(method)}</b>: {about}</p>

      {error && <div className="banner error">{error}</div>}

      {!result && (
        <>
          <Pipeline method={method} />
          <TryGroups pick={pick} random={random} />
        </>
      )}

      {result && <div className="layout">
        <aside className="card side">
          {result.ndcg10 !== undefined ? (
            <div className="score">
              <Ring value={result.ndcg10} />
              <div>
                <div className="score-value">{result.ndcg10.toFixed(3)}</div>
                <div className="muted small">NDCG@10</div>
                {delta !== undefined && (
                  <div className={delta >= 0 ? "delta up" : "delta down"}>
                    {delta >= 0 ? "▲ +" : "▼ "}{delta.toFixed(3)} vs {methodName(baselineOf(method))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <p className="muted small">Not a labelled query, so there is no score. Pick one from <b>Try</b> to see one.</p>
          )}
          {result.ndcg10 !== undefined && (
            <div className="label-strip" title="Human label of each result, rank 1 to 10">
              {result.hits.map((h) => <span key={h.productId} className={`l-bar l-${h.label ?? "unjudged"}`} />)}
            </div>
          )}
          <p className="muted small">
            {result.tookMs} ms{result.judgedSplit ? ` · labelled ${result.judgedSplit} query` : ""}
            {filtered ? " · filtered, so not scored" : ""}
          </p>
          {[["brand", brands], ["color", colors]].map(([key, values]) => (values as string[]).length > 0 && (
            <div key={key as string}>
              <h4>{key === "brand" ? "Brand" : "Colour"}</h4>
              <div className="chips">
                {(values as string[]).map((v) => (
                  <button key={v} className={filters[key as keyof Filters] === v ? "suggestion active" : "suggestion"}
                    onClick={() => toggle(key as keyof Filters, v)}>{v}</button>
                ))}
              </div>
            </div>
          ))}
          <h4>Try</h4>
          <div className="chips">
            <button className="suggestion" title="A random query from the 1,000 labelled test queries" onClick={random}>
              🎲 random test query
            </button>
            {TRY_QUERIES.map((q) => <button key={q} className="suggestion" onClick={() => pick(q)}>{q}</button>)}
          </div>
        </aside>

          <section className="card main">
            {result.understood && (
              <div className="banner small">
                LLM understanding: searched <b>{result.understood.search}</b>
                {result.understood.exclude.length > 0
                  ? <> and left out titles containing {result.understood.exclude.map((x) => <code key={x}> {x}</code>)}</>
                  : " with nothing excluded"}
              </div>
            )}
            <div className={answer ? "answer" : "answer idle"}>
              <div className="answer-head">
                <b>✨ Compare the top 3</b>
                <button className="ghost" disabled={streaming || result.hits.length === 0} onClick={compare}
                  title="A local LLM compares the top 3 results, using only their text">
                  {streaming ? "Writing…" : answer ? "Again" : "Ask the LLM"}
                </button>
              </div>
              {answer && (
                <p className="answer-text">
                  <Cited text={answer.text} />
                  {streaming && <span className="cursor" />}
                </p>
              )}
              {answer?.error && <div className="banner error small">{answer.error}</div>}
              {answer?.done && !answer.error && (
                <p className="muted small">
                  Local LLM, grounded only on the top 3 below · {((answer.tookMs ?? 0) / 1000).toFixed(1)} s · not evaluated
                </p>
              )}
            </div>
            {moves && (
              <p className="muted small hint">
                ▲▼ moved compared with {methodName(baselineOf(method))} · click a result to see why it ranks there
              </p>
            )}
            <HitList hits={result.hits} moves={moves} explain rankedBy={rankedBy(method)} />
            {result.ndcg10 !== undefined && <Legend />}
          </section>
      </div>}
    </div>
  );
}
