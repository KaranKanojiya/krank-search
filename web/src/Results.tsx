import { LABELS, type Hit, type SearchResult } from "./api";

export function LabelChip({ label }: { label?: Hit["label"] }) {
  if (!label) return null;
  return <span className={`chip l-${label}`} title={LABELS[label]}>{label === "unjudged" ? "?" : label}</span>;
}

export function Summary({ result }: { result: SearchResult }) {
  const exact = result.hits.filter((h) => h.label === "E").length;
  return (
    <div className="summary">
      <span className="badge">{result.tookMs} ms</span>
      {result.ndcg10 !== undefined ? (
        <>
          <span className="badge strong" title="Normalised discounted cumulative gain over the top 10, against the human labels">
            NDCG@10 {result.ndcg10.toFixed(3)}
          </span>
          <span className="badge">{exact} exact in top {result.hits.length}</span>
          <span className="badge muted-badge">labelled {result.judgedSplit} query</span>
        </>
      ) : (
        <span className="badge muted-badge">not a labelled query: no score</span>
      )}
    </div>
  );
}

export function HitList({ hits, compact = false, highlight }: { hits: Hit[]; compact?: boolean; highlight?: Set<string> }) {
  if (hits.length === 0) return <p className="muted">No products found.</p>;
  return (
    <ol className={compact ? "hits compact" : "hits"}>
      {hits.map((h) => (
        <li key={h.productId} className={highlight?.has(h.productId) ? "hit shared" : "hit"}>
          <span className="rank">{h.rank}</span>
          <LabelChip label={h.label} />
          <div className="hit-body">
            <div className="hit-title">{h.title || h.productId}</div>
            <div className="hit-meta">
              {h.brand && <span>{h.brand}</span>}
              {h.color && <span>{h.color}</span>}
              {!compact && <span className="mono">{h.productId}</span>}
              {!compact && <span className="mono">score {h.score.toFixed(3)}</span>}
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Legend() {
  return (
    <div className="legend">
      Human labels (ESCI):
      {(["E", "S", "C", "I", "unjudged"] as const).map((l) => (
        <span key={l}><LabelChip label={l} /> {LABELS[l]}</span>
      ))}
    </div>
  );
}
