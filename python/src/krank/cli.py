"""krank: build the subset, index it, search it, measure it."""

from __future__ import annotations

import argparse
import json
import sys

from krank.config import settings


def _searcher(s):
    from krank.embed import Embedder
    from krank.index import client
    from krank.rerank import Reranker
    from krank.search import Searcher
    return Searcher(client(s), s.index, Embedder(s.embed_model), Reranker(s.rerank_model))


def cmd_subset(args) -> None:
    from krank.data import build_subset
    s = settings()
    stats = build_subset(s.raw_dir, s.subset_dir)
    print(json.dumps(stats, indent=2))


def cmd_index(args) -> None:
    from krank.index import build
    print(json.dumps(build(settings(), recreate=args.recreate), indent=2))


def cmd_search(args) -> None:
    from krank.data import iter_products
    from krank.search import METHODS
    s = settings()
    method = METHODS[args.method]
    hits = _searcher(s).search(args.query, method, size=args.size)
    titles = {p["product_id"]: p for p in iter_products(s.subset_dir)}
    for rank, (pid, score) in enumerate(hits, 1):
        p = titles.get(pid, {})
        print(f"{rank:>3}. {score:8.4f}  {p.get('brand', '')[:20]:<20} {p.get('title', pid)[:90]}")


def cmd_eval(args) -> None:
    from krank import evaluate, report
    from krank.search import METHODS
    s = settings()
    methods = [METHODS[name] for name in args.methods.split(",")]
    print(f"{args.split}: {', '.join(m.name for m in methods)}")
    results = evaluate.run(_searcher(s), s.subset_dir, args.split, methods, limit=args.limit)
    print(f"saved {evaluate.save(results, s.evals_dir, args.split)}")
    stats_path = s.subset_dir / "stats.json"
    print(f"wrote {report.write(s.evals_dir, json.loads(stats_path.read_text()) if stats_path.exists() else None)}")


def cmd_tune(args) -> None:
    from krank import evaluate, report
    from krank.search import METHODS, minmax_method, rerank_method
    s = settings()
    if args.what == "fusion":
        weights = [round(w / 10, 1) for w in range(1, 10)]
        methods = [METHODS["bm25"], METHODS["vector"], METHODS["hybrid-rrf"]] + [minmax_method(w) for w in weights]
        print(f"dev: fusion sweep over BM25 weight {weights}")
    else:
        depths = [10, 20, 50, 100]
        methods = [METHODS["hybrid-minmax"]] + [rerank_method(METHODS["hybrid-minmax"], d) for d in depths]
        print(f"dev: rerank depth sweep {depths} with {s.rerank_model}")
    results = evaluate.run(_searcher(s), s.subset_dir, "dev", methods)
    print(f"saved {evaluate.save(results, s.evals_dir, f'dev-{args.what}')}")
    stats_path = s.subset_dir / "stats.json"
    print(f"wrote {report.write(s.evals_dir, json.loads(stats_path.read_text()) if stats_path.exists() else None)}")


def cmd_gate(args) -> None:
    from krank import gate
    if not gate.run(settings().evals_dir, update=args.update):
        sys.exit(1)


def cmd_serve(args) -> None:
    from krank.embed import Embedder
    from krank.rerank import Reranker
    from krank.serve import serve
    s = settings()
    serve(Embedder(s.embed_model), Reranker(s.rerank_model), args.port)


def main(argv: list[str] | None = None) -> None:
    from krank.search import METHODS
    parser = argparse.ArgumentParser(prog="krank", description=__doc__)
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("subset", help="build data/subset from the downloaded ESCI files").set_defaults(fn=cmd_subset)
    p = sub.add_parser("index", help="embed products and load them into OpenSearch")
    p.add_argument("--recreate", action="store_true", help="delete and rebuild the index")
    p.set_defaults(fn=cmd_index)
    p = sub.add_parser("search", help="search the catalogue")
    p.add_argument("query")
    p.add_argument("--method", choices=sorted(METHODS), default="bm25")
    p.add_argument("--size", type=int, default=10)
    p.set_defaults(fn=cmd_search)
    p = sub.add_parser("eval", help="measure methods on labelled queries")
    p.add_argument("--split", choices=["dev", "test"], default="test")
    p.add_argument("--methods", default=",".join(METHODS))
    p.add_argument("--limit", type=int, default=None, help="only the first N queries (quick checks)")
    p.set_defaults(fn=cmd_eval)
    p = sub.add_parser("tune", help="sweep fusion weights or rerank depth on the dev set")
    p.add_argument("what", nargs="?", choices=["fusion", "rerank"], default="fusion")
    p.set_defaults(fn=cmd_tune)
    p = sub.add_parser("gate", help="CI check: committed results are fresh and NDCG@10 has not regressed")
    p.add_argument("--update", action="store_true", help="accept the current test results as the new baseline")
    p.set_defaults(fn=cmd_gate)
    p = sub.add_parser("serve", help="model server for the Java API (query embeddings, reranking)")
    p.add_argument("--port", type=int, default=8001)
    p.set_defaults(fn=cmd_serve)
    args = parser.parse_args(argv)
    try:
        args.fn(args)
    except (ValueError, FileNotFoundError, RuntimeError) as e:
        sys.exit(f"error: {e}")


if __name__ == "__main__":
    main()
