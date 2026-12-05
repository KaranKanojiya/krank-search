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
    rerank_model: str = field(default_factory=lambda: os.environ.get("KR_RERANK_MODEL",
                                                                     "Xenova/ms-marco-MiniLM-L-6-v2"))
    data_dir: Path = REPO_ROOT / "data"
    evals_dir: Path = REPO_ROOT / "evals"

    @property
    def raw_dir(self) -> Path:
        return self.data_dir / "raw"

    @property
    def subset_dir(self) -> Path:
        return self.data_dir / "subset"


def settings() -> Settings:
    return Settings()
