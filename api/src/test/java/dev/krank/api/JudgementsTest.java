package dev.krank.api;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

class JudgementsTest {

    private final Judgements judgements = new Judgements(Map.of(
            "flat feet shoes", new Judgements.Judged("test", Map.of("A", "E", "B", "I"))));

    private SearchResult result(String query) {
        return new SearchResult(query, "bm25", 5, List.of(
                new SearchResult.Hit(1, "A", 2.0, "t", "b", "c"),
                new SearchResult.Hit(2, "Z", 1.0, "t", "b", "c")));
    }

    @Test
    void labelsJudgedQueriesAndMarksUnknownProducts() {
        SearchResult out = judgements.annotate(result("  flat   feet shoes "));
        assertThat(out.judgedSplit()).isEqualTo("test");
        assertThat(out.hits()).extracting(SearchResult.Hit::label).containsExactly("E", "unjudged");
        assertThat(out.ndcg10()).isEqualTo(1.0);
    }

    @Test
    void ndcgMatchesPythonDefinition() {
        // Python: metrics.ndcg_at(["b", "a"], {"a": "E", "b": "S"}) == 0.6876
        assertThat(Judgements.ndcgAt10(List.of("S", "E"), List.of("E", "S"))).isEqualTo(0.6876);
    }

    @Test
    void leavesOtherQueriesAlone() {
        SearchResult out = judgements.annotate(result("something else"));
        assertThat(out.judgedSplit()).isNull();
        assertThat(out.hits()).extracting(SearchResult.Hit::label).containsOnlyNulls();
    }
}
