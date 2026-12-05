"""CI eval gate: committed results must be fresh and must not regress.

CI cannot download ESCI or embed 85k products, so it checks the committed `evals/results/test.json`:
1. fresh: it was produced by the current ranking code (a hash of the files that decide rankings);
2. no regression: every method in `evals/baseline.json` is present and its NDCG@10 has not dropped
   by more than the tolerance.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

RANKING_FILES = ("search.py", "rerank.py", "text.py", "embed.py", "index.py", "metrics.py", "data.py",
                 "understand.py")
PACKAGE_DIR = Path(__file__).resolve().parent
DEFAULT_TOLERANCE = 0.005


def fingerprint(package_dir: Path = PACKAGE_DIR) -> str:
    digest = hashlib.sha256()
    for name in RANKING_FILES:
        digest.update(name.encode())
        # Normalise line endings so the hash is the same on every OS.
        digest.update((package_dir / name).read_bytes().replace(b"\r\n", b"\n"))
    return digest.hexdigest()[:16]


def check(results: dict, baseline: dict, current_fingerprint: str) -> list[str]:
    """Problems that should fail the build; empty when the gate passes."""
    problems = []
    if results.get("code_fingerprint") != current_fingerprint:
        problems.append(f"results are stale: produced by ranking code {results.get('code_fingerprint')}, "
                        f"current is {current_fingerprint}; run `make eval` and commit evals/")
    tolerance = baseline.get("tolerance", DEFAULT_TOLERANCE)
    for name, floor in baseline.get("ndcg@10", {}).items():
        method = results.get("methods", {}).get(name)
        if method is None:
            problems.append(f"{name}: missing from results")
        elif method["ndcg@10"] < floor - tolerance:
            problems.append(f"{name}: NDCG@10 {method['ndcg@10']:.4f} is below baseline {floor:.4f} "
                            f"(tolerance {tolerance})")
    return problems


def baseline_from(results: dict, tolerance: float = DEFAULT_TOLERANCE) -> dict:
    return {"tolerance": tolerance, "split": results["split"],
            "ndcg@10": {name: m["ndcg@10"] for name, m in results["methods"].items()}}


def run(evals_dir: Path, update: bool = False, log=print) -> bool:
    results_path, baseline_path = evals_dir / "results" / "test.json", evals_dir / "baseline.json"
    if not results_path.exists():
        raise FileNotFoundError(f"{results_path} not found: run `make eval`")
    results = json.loads(results_path.read_text())
    if update:
        baseline_path.write_text(json.dumps(baseline_from(results), indent=2) + "\n")
        log(f"wrote {baseline_path}")
    baseline = json.loads(baseline_path.read_text()) if baseline_path.exists() else {}
    problems = check(results, baseline, fingerprint())
    for p in problems:
        log(f"FAIL {p}")
    if not problems:
        log(f"gate passed: {len(baseline.get('ndcg@10', {}))} methods at or above baseline, results fresh")
    return not problems
