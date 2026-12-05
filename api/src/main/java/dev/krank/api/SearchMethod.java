package dev.krank.api;

import java.util.Arrays;

/** The search methods the API offers; names match the Python evaluation (evals/RESULTS.md). */
public enum SearchMethod {
    BM25("bm25", null, false),
    VECTOR("vector", null, false),
    HYBRID("hybrid-minmax", null, false),
    HYBRID_RERANK("hybrid-minmax-rerank", "base", false),
    HYBRID_RERANK_ESCI("hybrid-minmax-rerank-esci", "esci", false),
    /** Phase 3 experiment: an LLM removes "without X" from the query and X is excluded. Lost on test (RESULTS.md). */
    HYBRID_UNDERSTAND("hybrid-minmax-understand", null, true);

    private final String id;
    private final String reranker;
    private final boolean understands;

    SearchMethod(String id, String reranker, boolean understands) {
        this.id = id;
        this.reranker = reranker;
        this.understands = understands;
    }

    public boolean understands() {
        return understands;
    }

    public String id() {
        return id;
    }

    /** Model server reranker name ("base" or the ESCI fine-tuned "esci"), or null if this method doesn't rerank. */
    public String reranker() {
        return reranker;
    }

    public boolean reranks() {
        return reranker != null;
    }

    public boolean usesVector() {
        return this != BM25;
    }

    public boolean isHybrid() {
        return this == HYBRID || reranks() || understands;
    }

    public static SearchMethod fromId(String id) {
        return Arrays.stream(values()).filter(m -> m.id.equals(id)).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("method must be one of "
                        + Arrays.stream(values()).map(SearchMethod::id).toList()));
    }
}
