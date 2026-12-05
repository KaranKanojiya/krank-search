package dev.krank.api;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** OpenSearch request bodies; mirrors python/src/krank/search.py so the API ranks like the evaluation. */
public final class QueryBuilder {

    static final List<String> FIELDS = List.of("title^3", "brand^2", "color^1", "bullets^1", "description^0.5");
    static final List<String> SOURCE = List.of("title", "brand", "color", "bullets");

    private QueryBuilder() {
    }

    static Map<String, Object> bm25(String text) {
        return Map.of("multi_match", Map.of("query", text, "fields", FIELDS, "type", "cross_fields"));
    }

    static Map<String, Object> knn(float[] vector, int k) {
        return knn(vector, k, Filters.NONE);
    }

    static Map<String, Object> knn(float[] vector, int k, Filters filters) {
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("vector", vector);
        params.put("k", k);
        params.put("method_parameters", Map.of("ef_search", Math.max(100, k)));
        if (!filters.isEmpty()) { // applied during the graph search, so k results still come back
            params.put("filter", Map.of("bool", clauses(filters)));
        }
        return Map.of("knn", Map.of("embedding", params));
    }

    /** BM25 query narrowed by the filters; unchanged when there are none, as in the evaluation. */
    static Map<String, Object> bm25(String text, Filters filters) {
        if (filters.isEmpty()) {
            return bm25(text);
        }
        Map<String, Object> bool = new LinkedHashMap<>();
        bool.put("must", List.of(bm25(text)));
        bool.putAll(clauses(filters));
        return Map.of("bool", bool);
    }

    private static Map<String, Object> clauses(Filters filters) {
        Map<String, Object> out = new LinkedHashMap<>();
        List<Map<String, Object>> filter = new java.util.ArrayList<>();
        if (filters.brand() != null) {
            filter.add(Map.of("term", Map.of("brand.keyword", filters.brand())));
        }
        if (filters.color() != null) {
            filter.add(Map.of("term", Map.of("color.keyword", filters.color())));
        }
        if (!filter.isEmpty()) {
            out.put("filter", filter);
        }
        if (!filters.exclude().isEmpty()) {
            out.put("must_not", filters.exclude().stream()
                    .map(phrase -> Map.<String, Object>of("match_phrase", Map.of("title", phrase))).toList());
        }
        return out;
    }

    public static Map<String, Object> body(SearchMethod method, String text, float[] vector, int size) {
        return body(method, text, vector, size, Filters.NONE);
    }

    public static Map<String, Object> body(SearchMethod method, String text, float[] vector, int size, Filters filters) {
        Map<String, Object> query = switch (method) {
            case BM25 -> bm25(text, filters);
            case VECTOR -> knn(vector, size, filters);
            case HYBRID, HYBRID_RERANK, HYBRID_RERANK_ESCI, HYBRID_UNDERSTAND -> Map.of("hybrid", Map.of(
                    "queries", List.of(bm25(text, filters), knn(vector, size, filters)), "pagination_depth", size));
        };
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("size", size);
        body.put("_source", SOURCE);
        body.put("query", query);
        return body;
    }

    /** Scores of the given products alone: a BM25 query (or kNN search) restricted to their ids. */
    static Map<String, Object> scoreBody(String text, float[] vector, List<String> ids) {
        Map<String, Object> ids_ = Map.of("ids", Map.of("values", ids));
        Map<String, Object> query = vector == null
                ? Map.of("bool", Map.of("must", List.of(bm25(text)), "filter", List.of(ids_)))
                : Map.of("knn", Map.of("embedding", Map.of("vector", vector, "k", ids.size(), "filter", ids_)));
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("size", ids.size());
        body.put("_source", false);
        body.put("query", query);
        return body;
    }

    public static String pipelineName(double bm25Weight) {
        return "krank-minmax-%03d".formatted(Math.round(bm25Weight * 100));
    }

    public static Map<String, Object> pipelineBody(double bm25Weight) {
        double vectorWeight = Math.round((1 - bm25Weight) * 10000) / 10000.0;
        return Map.of("description", "KRank hybrid fusion: minmax",
                "phase_results_processors", List.of(Map.of("normalization-processor", Map.of(
                        "normalization", Map.of("technique", "min_max"),
                        "combination", Map.of("technique", "arithmetic_mean",
                                "parameters", Map.of("weights", List.of(bm25Weight, vectorWeight)))))));
    }

    /** Same short text the Python reranker reads: title | brand | colour | first ~200 chars of bullets. */
    public static String rerankText(Map<String, Object> source) {
        StringBuilder out = new StringBuilder();
        for (String field : List.of("title", "brand", "color")) {
            append(out, String.valueOf(source.getOrDefault(field, "")));
        }
        append(out, head(String.valueOf(source.getOrDefault("bullets", "")).replaceAll("\\s+", " ").strip(), 200));
        return out.toString();
    }

    private static void append(StringBuilder out, String part) {
        if (part.isEmpty() || part.equals("null")) {
            return;
        }
        if (!out.isEmpty()) {
            out.append(" | ");
        }
        out.append(part);
    }

    static String head(String text, int limit) {
        if (text.length() <= limit) {
            return text;
        }
        String cut = text.substring(0, limit);
        int space = cut.lastIndexOf(' ');
        return space > 0 ? cut.substring(0, space) : cut;
    }
}
