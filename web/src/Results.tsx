import { useLayoutEffect, useRef, useState } from "react";
import { LABELS, type Hit, type SearchResult } from "./api";

export function LabelChip({ label }: { label?: Hit["label"] }) {
  if (!label) return null;
  return <span className={`chip l-${label}`} title={LABELS[label]}>{label === "unjudged" ? "?" : label}</span>;
}

/** Brand initial on a colour derived from the brand name: ESCI has no product images. */
export function Avatar({ brand }: { brand: string }) {
  const hue = [...(brand || "?")].reduce((h, c) => h + c.charCodeAt(0), 0) % 360;
  return (
    <span className="avatar" style={{ "--hue": hue } as React.CSSProperties} title={brand || "no brand"}>
      {(brand || "?").charAt(0).toUpperCase()}
    </span>
  );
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

/** Movement against a baseline ranking: a number of places up (+) or down (-), or "new" if it wasn't there. */
export type Move = number | "new";

function MoveBadge({ move }: { move?: Move }) {
  if (move === undefined) return null;
  if (move === "new") return <span className="move new" title="not in the baseline's top 10">NEW</span>;
  if (move === 0) return <span className="move same" title="same place as the baseline">–</span>;
  return move > 0
    ? <span className="move up" title={`${move} places higher than the baseline`}>▲ {move}</span>
    : <span className="move down" title={`${-move} places lower than the baseline`}>▼ {-move}</span>;
}

const STEPS: [keyof NonNullable<Hit["scores"]>, string, string][] = [
  ["bm25", "Keyword (BM25)", "raw BM25 score: how strongly the words match"],
  ["vector", "Vector", "similarity of the query and product embeddings, 0-1"],
  ["fused", "Hybrid blend", "both lists min-max normalised and averaged, 0-1"],
  ["rerank", "Rerank", "cross-encoder score after reading query and product together"],
];

/** The score at each step, with bars relative to the best of the listed results at that step. */
function Why({ hit, hits, rankedBy }: { hit: Hit; hits: Hit[]; rankedBy?: string }) {
  const steps = STEPS.filter(([key]) => hits.some((h) => h.scores?.[key] !== undefined));
  if (!hit.scores || steps.length === 0) return <div className="why muted small">No per-step scores for this result.</div>;
  return (
    <div className="why" onClick={(e) => e.stopPropagation()}>
      <b>Why #{hit.rank}?</b>
      {steps.map(([key, name, about]) => {
        const values = hits.map((h) => h.scores?.[key]).filter((v): v is number => v !== undefined);
        const lo = Math.min(0, ...values);
        const hi = Math.max(...values);
        const value = hit.scores?.[key];
        const width = value === undefined || hi === lo ? 0 : ((value - lo) / (hi - lo)) * 100;
        return (
          <div key={key} className={key === rankedBy ? "step ranks" : "step"} title={about}>
            <span>{name}{key === rankedBy && <small> · ranks by this</small>}</span>
            <i><em className={key === "rerank" ? "rr" : ""} style={{ width: `${Math.max(width, 2)}%` }} /></i>
            <code>{value === undefined ? "–" : value.toFixed(3)}</code>
          </div>
        );
      })}
      <p className="muted small">Bars compare this result with the others in the list.</p>
    </div>
  );
}

type ListProps = {
  hits: Hit[];
  compact?: boolean;
  highlight?: Set<string>;
  moves?: Map<string, Move>;
  explain?: boolean;
  /** The score this method orders by: bm25, vector, fused or rerank. */
  rankedBy?: string;
};

export function HitList({ hits, compact = false, highlight, moves, explain = false, rankedBy }: ListProps) {
  const [open, setOpen] = useState<string | null>(null);
  const items = useRef(new Map<string, HTMLLIElement>());
  const before = useRef(new Map<string, number>());

  // FLIP: products that stay in the list glide from their old place to the new one; new ones fade in.
  useLayoutEffect(() => {
    const after = new Map<string, number>();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    items.current.forEach((el, id) => {
      const top = el.getBoundingClientRect().top + window.scrollY;
      after.set(id, top);
      if (reduce || before.current.size === 0) return;
      const was = before.current.get(id);
      if (was === undefined) {
        el.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 350, easing: "ease-out" });
      } else if (was !== top) {
        el.animate([{ transform: `translateY(${was - top}px)` }, { transform: "none" }], { duration: 500, easing: "cubic-bezier(.2,.8,.2,1)" });
      }
    });
    before.current = after;
  }, [hits]);

  if (hits.length === 0) return <p className="muted">No products found.</p>;
  return (
    <ol className={compact ? "hits compact" : "hits"}>
      {hits.map((h) => {
        const isOpen = explain && open === h.productId;
        return (
          <li key={h.productId}
            ref={(el) => { if (el) items.current.set(h.productId, el); else items.current.delete(h.productId); }}
            className={["hit", highlight?.has(h.productId) ? "shared" : "", explain ? "clickable" : "", isOpen ? "open" : ""].join(" ")}
            onClick={explain ? () => setOpen(isOpen ? null : h.productId) : undefined}>
            <span className="rank">{h.rank}</span>
            {moves && <MoveBadge move={moves.get(h.productId)} />}
            {!compact && <Avatar brand={h.brand} />}
            <LabelChip label={h.label} />
            <div className="hit-body">
              <div className="hit-title">{h.title || h.productId}</div>
              <div className="hit-meta">
                {h.brand && <span>{h.brand}</span>}
                {h.color && <span>{h.color}</span>}
                {!compact && <span className="mono">{h.productId}</span>}
                {!compact && <span className="mono">score {h.score.toFixed(3)}</span>}
              </div>
              {isOpen && <Why hit={h} hits={hits} rankedBy={rankedBy} />}
            </div>
          </li>
        );
      })}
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
