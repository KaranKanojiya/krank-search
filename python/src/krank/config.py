"""Settings from environment variables, with defaults for a local Mac."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlparse

REPO_ROOT = Path(__file__).resolve().parents[3]


def _opensearch_url() -> str:
    url = os.environ.get("KR_OPENSEARCH_URL", "http://localhost:9200").strip().rstrip("/")
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        raise ValueError(f"KR_OPENSEARCH_URL {url!r} must start with http:// or https://")
    # The local node runs without the security plugin: plain HTTP is allowed only on this machine.
    if parsed.scheme == "http" and parsed.hostname not in ("localhost", "127.0.0.1", "::1"):
        raise ValueError(f"KR_OPENSEARCH_URL {url!r} uses plain HTTP to another machine; use HTTPS")
    return url


@dataclass(frozen=True)
class Settings:
    opensearch_url: str = field(default_factory=_opensearch_url)
    index: str = field(default_factory=lambda: os.environ.get("KR_INDEX", "products"))
    embed_model: str = field(default_factory=lambda: os.environ.get("KR_EMBED_MODEL", "BAAI/bge-small-en-v1.5"))
    llm_model: str = field(default_factory=lambda: os.environ.get("KR_LLM_MODEL", "qwen3:4b-instruct"))
    # 1: never call the LLM; queries missing from the cache are searched unchanged (CI, fresh clones)
    llm_offline: bool = field(default_factory=lambda: os.environ.get("KR_LLM_OFFLINE", "0") == "1")
    rerank_model: str = field(default_factory=lambda: os.environ.get("KR_RERANK_MODEL",
                                                                     "Xenova/ms-marco-MiniLM-L-6-v2"))
    data_dir: Path = REPO_ROOT / "data"
    models_dir: Path = REPO_ROOT / "models"
    evals_dir: Path = REPO_ROOT / "evals"

    @property
    def raw_dir(self) -> Path:
        return self.data_dir / "raw"

    @property
    def subset_dir(self) -> Path:
        return self.data_dir / "subset"

    @property
    def understand_cache(self) -> Path:
        """LLM query-understanding answers, committed so evaluations replay offline."""
        return self.evals_dir / "cache" / "understand.jsonl"

    @property
    def esci_reranker_dir(self) -> Path:
        """The cross-encoder fine-tuned on ESCI train queries (`make train-rerank`)."""
        return self.models_dir / "reranker-esci"


def settings() -> Settings:
    return Settings()
