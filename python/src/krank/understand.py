"""Query understanding (phase 3): a local LLM reads negations like "without mesh liner".

Keyword and vector search both treat "mens bathing suits without mesh liner" as a request FOR mesh
liners: the words are there, so they match. Here a small local LLM (Ollama) splits such a query into
what the shopper wants ("mens bathing suits") and what they don't ("mesh liner"); the search then
uses the cleaned text and excludes products whose title contains an excluded phrase.

The model proposes, code decides:
- Only queries with a negation word reach the LLM (the same rule as the "negation" query type);
  every other query is searched unchanged, at no cost.
- The rewrite may only drop words from the query, never add any, and each excluded phrase must
  appear in the query; otherwise the query is searched unchanged.
- Answers are cached in `evals/cache/understand.jsonl` (committed), so evaluations replay offline
  and the API answers repeated queries instantly.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import threading
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path

from krank.querytypes import _NEGATION

DEFAULT_MODEL = "qwen3:4b-instruct"
_WORD = re.compile(r"[a-z0-9]+")
_NEGATION_WORDS = {"no", "not", "non", "without", "except", "free"}

PROMPT = """You read an online shopping search query and return JSON with two fields.
- search: the query with the unwanted part removed. Drop a negation word ("not", "without", "no", "except") together with the thing the shopper does NOT want. Keep everything else exactly as written, including numbers, symbols, sizes, models and brands. Do not add or change words.
- exclude: the things the shopper does NOT want, as short phrases copied from the query, else [].
- exclude: only the unwanted thing itself, without the negation word ("mesh liner", not "without mesh liner").
Return the query unchanged with exclude [] when the negation is part of what the shopper wants:
- a property: "sugar free", "non toxic", "non slip", "no show socks", "fragrance-free";
- a name, title or slogan: books, films, songs, posters, quotes ("birds are not real", "be strong but not rude").
Query: """

SCHEMA = {"type": "object", "required": ["search", "exclude"], "properties": {
    "search": {"type": "string"}, "exclude": {"type": "array", "items": {"type": "string"}}}}


@dataclass(frozen=True)
class Understanding:
    search: str
    exclude: tuple[str, ...] = ()

    @property
    def changed(self) -> bool:
        return bool(self.exclude)


def _words(text: str) -> list[str]:
    return _WORD.findall(text.lower())


def needs_llm(query: str) -> bool:
    return bool(_NEGATION.search(query))


def verify(query: str, answer: dict) -> Understanding:
    """Accept the model's answer only if it removes words and excludes phrases from the query itself."""
    unchanged = Understanding(query)
    if not isinstance(answer, dict):
        return unchanged
    search, exclude = answer.get("search"), answer.get("exclude")
    if not isinstance(search, str) or not isinstance(exclude, list) or not all(isinstance(e, str) for e in exclude):
        return unchanged
    # The model sometimes keeps the negation word ("without lines"); excluding that phrase would drop
    # exactly the products the shopper wants, so strip negation words and keep only the thing itself.
    exclude = [" ".join(w for w in _words(e) if w not in _NEGATION_WORDS) for e in exclude]
    exclude = [e for e in exclude if e]
    query_words, search_words = _words(query), _words(search)
    remaining = list(query_words)
    for w in search_words:  # every kept word must come from the query (multiset subset)
        if w not in remaining:
            return unchanged
        remaining.remove(w)
    padded = f" {' '.join(query_words)} "
    if not exclude or not search_words or any(f" {' '.join(_words(e))} " not in padded or not _words(e)
                                              for e in exclude):
        return unchanged
    return Understanding(search.strip(), tuple(exclude))


@dataclass
class Understander:
    cache_path: Path
    model: str = DEFAULT_MODEL
    ollama_url: str = field(default_factory=lambda: os.environ.get("KR_OLLAMA_URL", "http://127.0.0.1:11434"))
    offline: bool = False  # True: never call the LLM; cache misses search the query unchanged
    seed_paths: tuple[Path, ...] = ()  # read-only caches, e.g. the committed eval cache for the live server
    _cache: dict[str, dict] | None = None
    _lock: threading.Lock = field(default_factory=threading.Lock)

    @property
    def version(self) -> str:
        return hashlib.sha256(f"{self.model}\n{PROMPT}".encode()).hexdigest()[:12]

    def _load(self) -> dict[str, dict]:
        if self._cache is None:
            self._cache = {}
            for path in (*self.seed_paths, self.cache_path):
                if path.exists():
                    for row in map(json.loads, path.read_text().splitlines()):
                        if row.get("version") == self.version:
                            self._cache[row["query"]] = row["answer"]
        return self._cache

    def _ask(self, query: str) -> dict:
        body = {"model": self.model, "stream": False, "format": SCHEMA, "options": {"temperature": 0, "seed": 7},
                "messages": [{"role": "user", "content": PROMPT + query}]}
        request = urllib.request.Request(f"{self.ollama_url}/api/chat", json.dumps(body).encode(),
                                         {"Content-Type": "application/json"})
        with urllib.request.urlopen(request, timeout=120) as response:
            return json.loads(json.loads(response.read())["message"]["content"])

    def __call__(self, query: str) -> Understanding:
        if not needs_llm(query):
            return Understanding(query)
        with self._lock:
            cache = self._load()
            if query not in cache:
                if self.offline:
                    return Understanding(query)
                cache[query] = self._ask(query)
                self.cache_path.parent.mkdir(parents=True, exist_ok=True)
                with self.cache_path.open("a") as f:
                    f.write(json.dumps({"version": self.version, "query": query, "answer": cache[query]}) + "\n")
            return verify(query, cache[query])
