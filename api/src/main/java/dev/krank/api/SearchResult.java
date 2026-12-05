package dev.krank.api;

import java.util.List;


import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * `judgedSplit`, `ndcg10` and each hit's `label` are set only when the query is one of the labelled ESCI
 * queries; `ndcg10` uses the same gains as python/src/krank/metrics.py, over the returned hits.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record SearchResult(String query, String method, long tookMs, String judgedSplit, Double ndcg10,
                           List<Hit> hits) {

    public SearchResult(String query, String method, long tookMs, List<Hit> hits) {
        this(query, method, tookMs, null, null, hits);
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Hit(int rank, String productId, double score, String title, String brand, String color, String label) {

        public Hit(int rank, String productId, double score, String title, String brand, String color) {
            this(rank, productId, score, title, brand, color, null);
        }
    }
}
