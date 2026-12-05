import json

from krank.finetune import build_pairs


def test_pairs_come_from_one_split_with_metric_gains(tmp_path):
    (tmp_path / "queries.jsonl").write_text("\n".join(json.dumps(q) for q in [
        {"query_id": "1", "query": "red mug", "split": "train"},
        {"query_id": "2", "query": "blue cup", "split": "test"}]) + "\n")
    (tmp_path / "qrels.jsonl").write_text("\n".join(json.dumps(r) for r in [
        {"query_id": "1", "product_id": "a", "label": "E"},
        {"query_id": "1", "product_id": "b", "label": "S"},
        {"query_id": "2", "product_id": "a", "label": "I"}]) + "\n")
    (tmp_path / "products.jsonl").write_text("\n".join(json.dumps(p) for p in [
        {"product_id": "a", "title": "Red Mug", "brand": "Acme"},
        {"product_id": "b", "title": "Pink Mug"}]) + "\n")
    assert build_pairs(tmp_path, "train") == [("red mug", "Red Mug | Acme", 1.0), ("red mug", "Pink Mug", 0.1)]
