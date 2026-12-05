package dev.krank.api;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

@Service
public class SearchService {

    public static final int MAX_QUERY_CHARS = 300;
    public static final int MAX_SIZE = 50;
    private static final Logger log = LoggerFactory.getLogger(SearchService.class);
    /** Hit key holding the hybrid score from before reranking, for explanations. */
    private static final String FUSED = "_fused";

    private final KrankProperties props;
    private final RestClient opensearch;
    private final ModelClient models;
    private volatile boolean pipelineReady;

    public SearchService(KrankProperties props, RestClient.Builder builder, ModelClient models) {
        this.props = props;
        this.opensearch = builder.baseUrl(props.opensearchUrl()).build();
        this.models = models;
    }

    public SearchResult search(String rawQuery, SearchMethod method, int size) {
        return search(rawQuery, method, size, Filters.NONE, false, false);
    }

    /**
     * `details` adds each hit's bullets, for grounded answers. `explain` adds per-step scores (two small extra
     * queries after ranking; the ranking and `tookMs` are unaffected).
     */
    public SearchResult search(String rawQuery, SearchMethod method, int size, Filters filters, boolean details,
                               boolean explain) {
        String query = validate(rawQuery, size);
        long start = System.nanoTime();
        String text = query;
        ModelClient.Understood understood = null;
        if (method.understands()) {
            understood = models.understand(query);
            text = understood.search();
            filters = filters.withExclude(understood.exclude());
        }
        int fetch = method.reranks() ? Math.max(size, props.rerankDepth()) : size;
        float[] vector = method.usesVector() ? models.embed(text) : null;
        List<Map<String, Object>> hits = fetch(method, text, vector, fetch, filters);
        if (method.reranks()) {
            hits = rerank(text, hits, method.reranker());
        }
        long took = (System.nanoTime() - start) / 1_000_000;
        List<SearchResult.Hit> out = new ArrayList<>();
        for (int i = 0; i < Math.min(size, hits.size()); i++) {
            Map<String, Object> hit = hits.get(i);
            @SuppressWarnings("unchecked")
            Map<String, Object> source = (Map<String, Object>) hit.getOrDefault("_source", Map.of());
            out.add(new SearchResult.Hit(i + 1, (String) hit.get("_id"), ((Number) hit.get("_score")).doubleValue(),
                    str(source, "title"), str(source, "brand"), str(source, "color"), null,
                    details ? QueryBuilder.head(str(source, "bullets").replaceAll("\\s+", " ").strip(), 300) : null));
        }
        if (explain && !out.isEmpty()) {
            out = explain(method, text, vector, hits.subList(0, out.size()), out);
        }
        return new SearchResult(query, method.id(), took, out, understood);
    }

    private List<SearchResult.Hit> explain(SearchMethod method, String text, float[] vector,
                                           List<Map<String, Object>> ranked, List<SearchResult.Hit> out) {
        List<String> ids = out.stream().map(SearchResult.Hit::productId).toList();
        Map<String, Double> bm25 = scores(QueryBuilder.scoreBody(text, null, ids));
        Map<String, Double> knn = scores(QueryBuilder.scoreBody(text, vector == null ? models.embed(text) : vector, ids));
        List<SearchResult.Hit> explained = new ArrayList<>();
        for (int i = 0; i < out.size(); i++) {
            SearchResult.Hit h = out.get(i);
            Object fused = ranked.get(i).get(FUSED);
            explained.add(h.withScores(new SearchResult.Scores(bm25.get(h.productId()), knn.get(h.productId()),
                    method.isHybrid() ? (fused instanceof Number n ? n.doubleValue() : h.score()) : null,
                    method.reranks() && i < props.rerankDepth() ? h.score() : null)));
        }
        return explained;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Double> scores(Map<String, Object> body) {
        Map<String, Object> response = opensearch.post().uri("/" + props.index() + "/_search")
                .contentType(MediaType.APPLICATION_JSON).body(body).retrieve().body(Map.class);
        Map<String, Double> out = new java.util.HashMap<>();
        for (Map<String, Object> hit : (List<Map<String, Object>>) ((Map<String, Object>) response.get("hits")).get("hits")) {
            out.put((String) hit.get("_id"), ((Number) hit.get("_score")).doubleValue());
        }
        return out;
    }

    /** The best measured method the model server can run: the ESCI fine-tuned reranker if it is trained. */
    public SearchMethod bestMethod() {
        return models.available(SearchMethod.HYBRID_RERANK_ESCI) ? SearchMethod.HYBRID_RERANK_ESCI
                : SearchMethod.HYBRID_RERANK;
    }

    static String validate(String query, int size) {
        String text = query == null ? "" : query.strip();
        if (text.isEmpty() || text.length() > MAX_QUERY_CHARS) {
            throw new IllegalArgumentException("query must be 1-" + MAX_QUERY_CHARS + " characters");
        }
        if (size < 1 || size > MAX_SIZE) {
            throw new IllegalArgumentException("size must be 1-" + MAX_SIZE);
        }
        return text;
    }

    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> fetch(SearchMethod method, String text, float[] vector, int size,
                                            Filters filters) {
        String uri = "/" + props.index() + "/_search";
        if (method.isHybrid()) {
            ensurePipeline();
            uri += "?search_pipeline=" + QueryBuilder.pipelineName(props.bm25Weight());
        }
        Map<String, Object> response = opensearch.post().uri(uri).contentType(MediaType.APPLICATION_JSON)
                .body(QueryBuilder.body(method, text, vector, size, filters)).retrieve().body(Map.class);
        Map<String, Object> hits = (Map<String, Object>) response.get("hits");
        return new ArrayList<>((List<Map<String, Object>>) hits.get("hits"));
    }

    /** Cross-encoder reorders the top `rerankDepth` hits; the rest keep their order below them. */
    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> rerank(String text, List<Map<String, Object>> hits, String model) {
        int depth = Math.min(props.rerankDepth(), hits.size());
        if (depth == 0) {
            return hits;
        }
        List<Map<String, Object>> head = new ArrayList<>();
        List<String> texts = new ArrayList<>();
        for (Map<String, Object> hit : hits.subList(0, depth)) {
            texts.add(QueryBuilder.rerankText((Map<String, Object>) hit.getOrDefault("_source", Map.of())));
        }
        List<Double> scores = models.rerank(text, texts, model);
        for (int i = 0; i < depth; i++) {
            Map<String, Object> copy = new java.util.HashMap<>(hits.get(i));
            copy.put(FUSED, hits.get(i).get("_score"));
            copy.put("_score", scores.get(i));
            head.add(copy);
        }
        head.sort(Comparator.comparingDouble((Map<String, Object> h) -> ((Number) h.get("_score")).doubleValue()).reversed());
        double floor = scores.stream().mapToDouble(Double::doubleValue).min().orElse(0);
        List<Map<String, Object>> out = new ArrayList<>(head);
        for (int i = depth; i < hits.size(); i++) {
            Map<String, Object> copy = new java.util.HashMap<>(hits.get(i));
            copy.put(FUSED, hits.get(i).get("_score"));
            copy.put("_score", floor - 1 - (i - depth));
            out.add(copy);
        }
        return out;
    }

    private void ensurePipeline() {
        if (pipelineReady) {
            return;
        }
        String name = QueryBuilder.pipelineName(props.bm25Weight());
        opensearch.put().uri("/_search/pipeline/" + name).contentType(MediaType.APPLICATION_JSON)
                .body(QueryBuilder.pipelineBody(props.bm25Weight())).retrieve().toBodilessEntity();
        log.info("search pipeline {} ready", name);
        pipelineReady = true;
    }

    private static String str(Map<String, Object> source, String field) {
        Object value = source.get(field);
        return value == null ? "" : value.toString();
    }
}
