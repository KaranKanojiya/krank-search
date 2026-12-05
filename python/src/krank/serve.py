"""Local model server for the Java API: query embeddings and cross-encoder scores over HTTP.

The models run in Python (fastembed, ONNX), so the API asks this process for them instead of
loading a second copy in the JVM. Bound to 127.0.0.1; inputs are size-checked.
"""

from __future__ import annotations

import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from krank.embed import Embedder
from krank.rerank import Reranker
from krank.search import MAX_QUERY_CHARS

MAX_BODY_BYTES = 512 * 1024
MAX_TEXTS = 100
MAX_TEXT_CHARS = 2000


def _texts(value, limit: int) -> list[str]:
    if not isinstance(value, list) or not 1 <= len(value) <= MAX_TEXTS or \
            not all(isinstance(t, str) and 0 < len(t) <= limit for t in value):
        raise ValueError(f"texts must be 1-{MAX_TEXTS} non-empty strings of at most {limit} characters")
    return value


def handle(path: str, body: dict, embedder: Embedder, reranker: Reranker,
           rerankers: dict[str, Reranker] | None = None, understander=None) -> dict:
    if path == "/embed":
        texts = _texts(body.get("texts"), MAX_QUERY_CHARS)
        return {"model": embedder.model, "vectors": embedder.queries(texts).round(6).tolist()}
    if path == "/rerank":
        query = body.get("query")
        if not isinstance(query, str) or not 0 < len(query) <= MAX_QUERY_CHARS:
            raise ValueError(f"query must be 1-{MAX_QUERY_CHARS} characters")
        available = {"base": reranker, **(rerankers or {})}
        name = body.get("model", "base")
        if name not in available:
            raise ValueError(f"model must be one of {sorted(available)}")
        chosen = available[name]
        return {"model": chosen.model, "scores": chosen.scores(query, _texts(body.get("texts"), MAX_TEXT_CHARS))}
    if path == "/understand":
        query = body.get("query")
        if not isinstance(query, str) or not 0 < len(query.strip()) <= MAX_QUERY_CHARS:
            raise ValueError(f"query must be 1-{MAX_QUERY_CHARS} characters")
        if understander is None:
            raise LookupError(path)
        understood = understander(query.strip())
        return {"search": understood.search, "exclude": list(understood.exclude)}
    raise LookupError(path)


def serve(embedder: Embedder, reranker: Reranker, port: int, log=print,
          rerankers: dict[str, Reranker] | None = None, understander=None) -> None:
    rerankers = rerankers or {}

    class Handler(BaseHTTPRequestHandler):
        def _send(self, status: int, payload: dict) -> None:
            data = json.dumps(payload).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            if self.path == "/health":
                self._send(200, {"status": "ok", "embed_model": embedder.model, "rerank_model": reranker.model,
                                 "rerankers": ["base", *sorted(rerankers)], "understand": understander is not None})
            else:
                self._send(404, {"error": "not found"})

        def do_POST(self):
            if self.headers.get("Content-Length") is None:
                return self._send(411, {"error": "Content-Length required"})
            length = int(self.headers["Content-Length"])
            if not 0 < length <= MAX_BODY_BYTES:
                return self._send(413, {"error": f"body must be 1-{MAX_BODY_BYTES} bytes"})
            try:
                self._send(200, handle(self.path, json.loads(self.rfile.read(length)), embedder, reranker,
                                                 rerankers, understander))
            except LookupError:
                self._send(404, {"error": "not found"})
            except (ValueError, json.JSONDecodeError, AttributeError) as e:
                self._send(400, {"error": str(e)})
            except OSError as e:  # the LLM (Ollama) is down or timed out
                self._send(502, {"error": f"LLM unavailable: {e}"})

        def log_message(self, fmt, *args):
            pass

    embedder.queries(["warm up"])
    for r in [reranker, *rerankers.values()]:
        r.scores("warm up", ["warm up"])
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    log(f"model server on http://127.0.0.1:{port} (embed {embedder.model}, rerank {reranker.model}"
        + "".join(f", {n} {r.model}" for n, r in rerankers.items()) + ")")
    server.serve_forever()
