import { useEffect, useState } from "react";
import { getJson, methodName } from "./api";

type MethodResult = {
  "ndcg@10": number; "mrr@10": number; "recall@100": number; "judged@10": number;
  p50_ms: number; p95_ms: number; "ndcg@10_by_tag": Record<string, number>;
};
type RunResult = {
  split: string; queries: number; created: string;
  methods: Record<string, MethodResult>; tag_counts?: Record<string, number>;
  examples?: { bm25_wins: Example[]; vector_wins: Example[] };
};
type Example = { query: string; bm25: number; vector: number };
type Evals = { test?: RunResult; devFusion?: RunResult; devRerank?: RunResult };

const TAGS = ["short (1-2 words)", "medium (3-5 words)", "long (6+ words)", "has a number", "names a brand", "negation"];

function MethodTable({ run }: { run: RunResult }) {
  const best = Math.max(...Object.values(run.methods).map((m) => m["ndcg@10"]));
  return (
    <table>
      <thead>
        <tr><th>Method</th><th>NDCG@10</th><th>MRR@10</th><th>Recall@100</th><th>p50 ms</th><th>p95 ms</th><th></th></tr>
      </thead>
      <tbody>
        {Object.entries(run.methods).map(([name, m]) => (
          <tr key={name} className={m["ndcg@10"] === best ? "best" : ""}>
            <td><code>{name}</code></td>
            <td>{m["ndcg@10"].toFixed(4)}</td>
            <td>{m["mrr@10"].toFixed(4)}</td>
            <td>{m["recall@100"].toFixed(4)}</td>
            <td>{m.p50_ms}</td>
            <td>{m.p95_ms}</td>
            <td className="bar-cell"><div className="bar" style={{ width: `${(m["ndcg@10"] / best) * 100}%` }} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function Evals() {
  const [evals, setEvals] = useState<Evals | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getJson<Evals>("/api/evals").then(setEvals).catch((e) => setError(e.message));
  }, []);

  if (error) return <div className="page"><div className="banner error">{error}</div></div>;
  if (!evals) return <div className="page"><p className="muted">Loading…</p></div>;
  const { test, devFusion, devRerank } = evals;
  if (!test) return <div className="page"><div className="banner">No results yet: run <code>make eval</code>.</div></div>;

  const tags = TAGS.filter((t) => test.tag_counts?.[t]);
  return (
    <div className="page">
      <div className="card">
        <h2>Test set: {test.queries.toLocaleString()} labelled queries</h2>
        <p className="muted small">
          Every query searches all 85,369 products; unjudged results count as irrelevant. Weights and depths were chosen on the dev
          set, never here. Run {test.created}.
        </p>
        <MethodTable run={test} />
      </div>

      {tags.length > 0 && (
        <div className="card">
          <h2>NDCG@10 by query type</h2>
          <table>
            <thead>
              <tr><th>Method</th>{tags.map((t) => <th key={t}>{t} ({test.tag_counts![t]})</th>)}</tr>
            </thead>
            <tbody>
              {Object.entries(test.methods).map(([name, m]) => (
                <tr key={name}>
                  <td><code>{name}</code></td>
                  {tags.map((t) => {
                    const best = Math.max(...Object.values(test.methods).map((x) => x["ndcg@10_by_tag"][t] ?? 0));
                    const v = m["ndcg@10_by_tag"][t] ?? 0;
                    return <td key={t} className={v === best ? "best-cell" : ""}>{v.toFixed(3)}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {test.examples && (
        <div className="card">
          <h2>Where keyword and vector search disagree</h2>
          <p className="muted small">BM25 wins on rare names and model numbers; vector search wins on paraphrases and typos.</p>
          <table>
            <thead><tr><th>Query</th><th>{methodName("bm25")} NDCG@10</th><th>{methodName("vector")} NDCG@10</th></tr></thead>
            <tbody>
              {[...test.examples.bm25_wins, ...test.examples.vector_wins].map((e) => (
                <tr key={e.query}>
                  <td>{e.query}</td>
                  <td className={e.bm25 > e.vector ? "best-cell" : ""}>{e.bm25.toFixed(3)}</td>
                  <td className={e.vector > e.bm25 ? "best-cell" : ""}>{e.vector.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {devFusion && (
        <div className="card">
          <h2>Tuning: hybrid BM25 weight (dev, {devFusion.queries} queries)</h2>
          <MethodTable run={devFusion} />
        </div>
      )}
      {devRerank && (
        <div className="card">
          <h2>Tuning: rerank depth (dev, {devRerank.queries} queries)</h2>
          <p className="muted small">Deeper reranking costs latency and, with this off-the-shelf model, did not help: depth 10 was chosen.</p>
          <MethodTable run={devRerank} />
        </div>
      )}
    </div>
  );
}
