package dev.krank.api;

import java.util.List;


import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * `judgedSplit`, `ndcg10` and each hit's `label` are set only when the query is one of the labelled ESCI
 * queries; `ndcg10` uses the same gains as python/src/krank/metrics.py, over the returned hits.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record SearchResult(String query, String method, long tookMs, String judgedSplit, Double ndcg10,
                           List<Hit> hits, ModelClient.Understood understood) {

    public SearchResult(String query, String method, long tookMs, List<Hit> hits) {
        this(query, method, tookMs, null, null, hits, null);
    }

    public SearchResult(String query, String method, long tookMs, List<Hit> hits, ModelClient.Understood understood) {
        this(query, method, tookMs, null, null, hits, understood);
    }

    /**
     * `bullets` (first ~300 chars) is filled only for grounded answers; `scores` only when /api/search is asked
     * to explain.
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Hit(int rank, String productId, double score, String title, String brand, String color, String label,
                      String bullets, Scores scores) {

        public Hit(int rank, String productId, double score, String title, String brand, String color) {
            this(rank, productId, score, title, brand, color, null, null, null);
        }

        public Hit(int rank, String productId, double score, String title, String brand, String color, String label,
                   String bullets) {
            this(rank, productId, score, title, brand, color, label, bullets, null);
        }

        Hit withScores(Scores s) {
            return new Hit(rank, productId, score, title, brand, color, label, bullets, s);
        }
    }

    /**
     * Why a hit ranks where it does: its raw BM25 score and vector similarity for the searched text, the hybrid
     * (min-max fused) score, and the cross-encoder score. Null where a step doesn't apply or didn't find the product.
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Scores(Double bm25, Double vector, Double fused, Double rerank) {
    }
}
