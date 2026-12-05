"""Fine-tune the cross-encoder on ESCI training queries (phase 4b).

The off-the-shelf reranker was trained on web search (MS MARCO): it rewards a product whose title
repeats the query, so a phone case beats the phone. Here it learns from shoppers' labels instead.

- Data: labelled (query, product) pairs from the **train** split only; dev chooses settings, test reports.
- Target: the same graded gains the metric uses (E 1.0, S 0.1, C 0.01, I 0), as soft labels for
  binary cross-entropy on the model's single logit.
- Output: an ONNX model plus tokenizer in `models/reranker-esci/`, served by fastembed like the base
  model, so the API and model server need no PyTorch. Training needs `pip install -e '.[train]'`.
"""

from __future__ import annotations

import json
import random
import time
from pathlib import Path

from krank.data import iter_products, load_qrels, load_queries
from krank.metrics import GAINS
from krank.rerank import rerank_text

BASE_CHECKPOINT = "cross-encoder/ms-marco-MiniLM-L6-v2"  # PyTorch weights of the base reranker


def build_pairs(subset_dir: Path, split: str = "train") -> list[tuple[str, str, float]]:
    """(query, product text, target gain) for every labelled pair in one split."""
    needed: dict[str, dict] = {}
    queries = load_queries(subset_dir, split)
    qrels = load_qrels(subset_dir)
    wanted = {pid for q in queries for pid in qrels.get(q["query_id"], {})}
    for product in iter_products(subset_dir):
        if product["product_id"] in wanted:
            needed[product["product_id"]] = product
    pairs = []
    for q in queries:
        for pid, label in sorted(qrels.get(q["query_id"], {}).items()):
            if pid in needed:
                pairs.append((q["query"], rerank_text(needed[pid]), GAINS[label]))
    return pairs


def _device():
    import torch
    if torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cuda" if torch.cuda.is_available() else "cpu")


def train(subset_dir: Path, out_dir: Path, epochs: int = 2, batch_size: int = 32, lr: float = 2e-5,
          max_length: int = 128, seed: int = 7, log=print) -> dict:
    import torch
    from transformers import AutoModelForSequenceClassification, AutoTokenizer

    random.seed(seed)
    torch.manual_seed(seed)
    pairs = build_pairs(subset_dir, "train")
    log(f"{len(pairs):,} labelled pairs from the train split")

    device = _device()
    tokenizer = AutoTokenizer.from_pretrained(BASE_CHECKPOINT)
    model = AutoModelForSequenceClassification.from_pretrained(BASE_CHECKPOINT).to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=0.01)
    steps = epochs * ((len(pairs) + batch_size - 1) // batch_size)
    warmup = steps // 10
    schedule = torch.optim.lr_scheduler.LambdaLR(
        optimizer, lambda s: min((s + 1) / warmup, max(0.0, (steps - s) / (steps - warmup))))
    loss_fn = torch.nn.BCEWithLogitsLoss()

    started, step = time.time(), 0
    model.train()
    for epoch in range(epochs):
        random.shuffle(pairs)
        running = 0.0
        for i in range(0, len(pairs), batch_size):
            chunk = pairs[i:i + batch_size]
            enc = tokenizer([p[0] for p in chunk], [p[1] for p in chunk], truncation=True,
                            max_length=max_length, padding=True, return_tensors="pt").to(device)
            target = torch.tensor([p[2] for p in chunk], dtype=torch.float32, device=device)
            loss = loss_fn(model(**enc).logits.squeeze(-1), target)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            schedule.step()
            optimizer.zero_grad()
            running += loss.item()
            step += 1
            if step % 200 == 0:
                log(f"epoch {epoch + 1} step {step}/{steps} loss {running / 200:.4f} ({time.time() - started:.0f} s)")
                running = 0.0

    export(model.to("cpu").eval(), tokenizer, out_dir, max_length)
    info = {"base": BASE_CHECKPOINT, "pairs": len(pairs), "epochs": epochs, "batch_size": batch_size,
            "lr": lr, "max_length": max_length, "seed": seed, "seconds": round(time.time() - started)}
    (out_dir / "training.json").write_text(json.dumps(info, indent=2) + "\n")
    log(f"saved {out_dir} in {info['seconds']} s")
    return info


def export(model, tokenizer, out_dir: Path, max_length: int) -> None:
    import torch

    out_dir.mkdir(parents=True, exist_ok=True)
    tokenizer.save_pretrained(out_dir)
    model.config.save_pretrained(out_dir)
    sample = tokenizer(["query"], ["product"], return_tensors="pt", padding="max_length", max_length=16)
    names = ["input_ids", "attention_mask", "token_type_ids"]
    dynamic = {n: {0: "batch", 1: "sequence"} for n in names}
    dynamic["logits"] = {0: "batch"}
    torch.onnx.export(model, tuple(sample[n] for n in names), out_dir / "model.onnx", input_names=names,
                      output_names=["logits"], dynamic_axes=dynamic, opset_version=17, dynamo=False)
