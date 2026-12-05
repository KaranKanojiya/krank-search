package dev.krank.api;

import java.util.Arrays;

/** The search methods the API offers; names match the Python evaluation (evals/RESULTS.md). */
public enum SearchMethod {
    BM25("bm25"),
    VECTOR("vector"),
    HYBRID("hybrid-minmax"),
    HYBRID_RERANK("hybrid-minmax-rerank");

    private final String id;

    SearchMethod(String id) {
        this.id = id;
    }

    public String id() {
        return id;
    }

    public boolean usesVector() {
        return this != BM25;
    }

    public boolean isHybrid() {
        return this == HYBRID || this == HYBRID_RERANK;
    }

    public static SearchMethod fromId(String id) {
        return Arrays.stream(values()).filter(m -> m.id.equals(id)).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("method must be one of "
                        + Arrays.stream(values()).map(SearchMethod::id).toList()));
    }
}
