import { useEffect, useState } from "react";
import { getJson, TRY_GROUPS } from "./api";

type Evals = { test?: { queries: number; methods: Record<string, { "ndcg@10": number }> } };

/** Headline and measured stats, from the committed test results. */
export function HomeIntro() {
  const [evals, setEvals] = useState<Evals | null>(null);
  useEffect(() => { getJson<Evals>("/api/evals").then(setEvals).catch(() => setEvals(null)); }, []);
  const methods = evals?.test?.methods;
  const best = methods ? Math.max(...Object.values(methods).map((m) => m["ndcg@10"])) : undefined;
  const bm25 = methods?.bm25?.["ndcg@10"];

  return (
    <div className="home-intro">
      <span className="eyebrow">Amazon ESCI · scored against human labels</span>
      <h1>Search <span className="grad">85,369 real products</span>.<br />See how well every method ranks.</h1>
      <p className="muted lede">
        Keyword (BM25), vector, a hybrid blend and a fine-tuned reranker, each scored with NDCG@10
        on {evals?.test?.queries?.toLocaleString() ?? "1,000"} labelled test queries.
      </p>
      <div className="stats">
        <div><b>85,369</b><span>products</span></div>
        <div><b>4,500</b><span>labelled queries</span></div>
        {best !== undefined && <div><b>{best.toFixed(3)}</b><span>best NDCG@10 (test)</span></div>}
        {best !== undefined && bm25 && <div><b>+{((best / bm25 - 1) * 100).toFixed(1)}%</b><span>vs BM25</span></div>}
      </div>
    </div>
  );
}

/** The steps the selected method runs, lit; the others dimmed. */
export function Pipeline({ method }: { method: string }) {
  const hybrid = method.startsWith("hybrid");
  const on = {
    llm: method.endsWith("understand"),
    bm25: method === "bm25" || hybrid,
    vector: method === "vector" || hybrid,
    blend: hybrid,
    rerank: method.includes("rerank"),
  };
  const node = (lit: boolean, name: string, sub: string, hot = false) => (
    <div className={`node${lit ? "" : " dim"}${hot ? " hot" : ""}`}>{name}<small>{sub}</small></div>
  );
  return (
    <div className="pipe" aria-label="What the selected method runs">
      {on.llm && <>{node(true, "LLM rewrite", "negations only")}<i className="wire" /></>}
      <div className="stack">
        {node(on.bm25, "BM25", "keywords", method === "bm25")}
        {node(on.vector, "Vector", "meaning", method === "vector")}
      </div>
      <i className={on.blend ? "wire" : "wire dim"} />
      {node(on.blend, "Hybrid blend", "min-max, 50/50", method === "hybrid-minmax")}
      <i className={on.rerank ? "wire" : "wire dim"} />
      {node(on.rerank, method.endsWith("esci") ? "Fine-tuned rerank" : "Rerank", "top 10", on.rerank)}
      <i className="wire" />
      {node(true, "Top 10", "+ NDCG@10")}
    </div>
  );
}

/** Grouped suggestions; every one is a labelled query, so it gets a score. */
export function TryGroups({ pick, random }: { pick: (q: string) => void; random: () => void }) {
  return (
    <>
      <div className="groups">
        {TRY_GROUPS.map((g) => (
          <div key={g.title} className="card group">
            <h3>{g.icon} {g.title}</h3>
            <p className="muted small">{g.about}</p>
            <div className="chips">
              {g.queries.map(({ q, note }) => (
                <button key={q} className="suggestion" onClick={() => pick(q)}
                  title={note?.includes("→") ? "Live NDCG@10: Hybrid → Hybrid + fine-tuned rerank" : undefined}>
                  {q}{note && <em>{note}</em>}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="dice">
        <button className="suggestion" title="A random query from the 1,000 labelled test queries" onClick={random}>
          🎲 random test query
        </button>
      </div>
    </>
  );
}
