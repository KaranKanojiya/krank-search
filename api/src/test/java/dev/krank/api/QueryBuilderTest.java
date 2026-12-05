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
}
