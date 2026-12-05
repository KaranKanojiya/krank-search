package dev.krank.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

class QueryBuilderTest {

    @Test
    @SuppressWarnings("unchecked")
    void hybridCombinesBm25AndKnn() {
        Map<String, Object> body = QueryBuilder.body(SearchMethod.HYBRID, "nike shoes", new float[] {0.1f, 0.2f}, 10);
        Map<String, Object> hybrid = (Map<String, Object>) ((Map<String, Object>) body.get("query")).get("hybrid");
        List<Map<String, Object>> queries = (List<Map<String, Object>>) hybrid.get("queries");
        assertThat(queries).extracting(q -> q.keySet().iterator().next()).containsExactly("multi_match", "knn");
        assertThat(body.get("size")).isEqualTo(10);
    }

    @Test
    void pipelineMatchesPythonNaming() {
        assertThat(QueryBuilder.pipelineName(0.5)).isEqualTo("krank-minmax-050");
        assertThat(QueryBuilder.pipelineName(0.3)).isEqualTo("krank-minmax-030");
    }

    @Test
    void rerankTextIsShortAndSkipsEmptyFields() {
        String text = QueryBuilder.rerankText(Map.of("title", "Mug", "brand", "Acme", "color", "",
                "bullets", "word ".repeat(200)));
        assertThat(text).startsWith("Mug | Acme | word");
        assertThat(text.length()).isLessThan(230);
    }

    @Test
    void validationRejectsBadInput() {
        assertThatThrownBy(() -> SearchService.validate("  ", 10)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> SearchService.validate("x".repeat(301), 10)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> SearchService.validate("ok", 51)).isInstanceOf(IllegalArgumentException.class);
        assertThat(SearchService.validate("  ok ", 10)).isEqualTo("ok");
    }

    @Test
    void plainHttpOnlyToLocalhost() {
        KrankProperties.requireLocalOrHttps("x", "http://localhost:9200");
        KrankProperties.requireLocalOrHttps("x", "https://search.example.org");
        assertThatThrownBy(() -> KrankProperties.requireLocalOrHttps("x", "http://10.0.0.5:9200"))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void unknownMethodIsRejected() {
        assertThat(SearchMethod.fromId("hybrid-minmax-rerank")).isEqualTo(SearchMethod.HYBRID_RERANK);
        assertThatThrownBy(() -> SearchMethod.fromId("magic")).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void eachRerankMethodNamesItsModel() {
        assertThat(SearchMethod.fromId("hybrid-minmax-rerank-esci")).isEqualTo(SearchMethod.HYBRID_RERANK_ESCI);
        assertThat(SearchMethod.HYBRID_RERANK.reranker()).isEqualTo("base");
        assertThat(SearchMethod.HYBRID_RERANK_ESCI.reranker()).isEqualTo("esci");
        assertThat(SearchMethod.HYBRID.reranks()).isFalse();
        assertThat(SearchMethod.HYBRID_RERANK_ESCI.isHybrid()).isTrue();
    }

    @Test
    @SuppressWarnings("unchecked")
    void filtersNarrowBothBm25AndKnnLikeThePythonExclusions() {
        Filters filters = new Filters("Acme", " Blue ", List.of("knife"));
        Map<String, Object> body = QueryBuilder.body(SearchMethod.HYBRID_UNDERSTAND, "multitool", new float[] {0.1f}, 10,
                filters);
        Map<String, Object> hybrid = (Map<String, Object>) ((Map<String, Object>) body.get("query")).get("hybrid");
        List<Map<String, Object>> queries = (List<Map<String, Object>>) hybrid.get("queries");
        Map<String, Object> bool = (Map<String, Object>) queries.get(0).get("bool");
        assertThat(bool.get("must_not")).isEqualTo(List.of(Map.of("match_phrase", Map.of("title", "knife"))));
        assertThat(bool.get("filter")).isEqualTo(List.of(Map.of("term", Map.of("brand.keyword", "Acme")),
                Map.of("term", Map.of("color.keyword", "Blue"))));
        Map<String, Object> knn = (Map<String, Object>) ((Map<String, Object>) queries.get(1).get("knn")).get("embedding");
        assertThat(((Map<String, Object>) knn.get("filter")).get("bool")).isEqualTo(bool.entrySet().stream()
                .filter(e -> !e.getKey().equals("must")).collect(java.util.stream.Collectors.toMap(
                        Map.Entry::getKey, Map.Entry::getValue)));
    }

    @Test
    void noFiltersLeavesTheEvaluatedQueryUnchanged() {
        assertThat(QueryBuilder.bm25("mug", Filters.NONE)).isEqualTo(QueryBuilder.bm25("mug"));
        assertThat(QueryBuilder.knn(new float[] {0.1f}, 5).toString()).doesNotContain("filter");
    }

    @Test
    @SuppressWarnings("unchecked")
    void scoreBodiesAreRestrictedToTheRankedIds() {
        List<String> ids = List.of("B1", "B2");
        Map<String, Object> bm25 = QueryBuilder.scoreBody("mug", null, ids);
        assertThat(bm25.get("size")).isEqualTo(2);
        assertThat(bm25.toString()).contains("ids={values=[B1, B2]}").contains("multi_match");
        Map<String, Object> knn = (Map<String, Object>) ((Map<String, Object>) ((Map<String, Object>)
                QueryBuilder.scoreBody("mug", new float[] {0.1f}, ids).get("query")).get("knn")).get("embedding");
        assertThat(knn.get("k")).isEqualTo(2);
        assertThat(knn.get("filter")).isEqualTo(Map.of("ids", Map.of("values", ids)));
    }
}
