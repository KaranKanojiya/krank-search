package dev.krank.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;
import java.util.Random;

import org.junit.jupiter.api.Test;

class AnswerServiceTest {

    @Test
    void citationsOfProductsTheModelWasNotShownAreRemoved() {
        assertThat(AnswerService.clean("[1] is best; [2] is cheaper [7].", 3)).isEqualTo("[1] is best; [2] is cheaper .");
        assertThat(AnswerService.clean("x".repeat(2000), 3)).hasSize(AnswerService.MAX_ANSWER_CHARS + 1);
        assertThatThrownBy(() -> AnswerService.clean(" ", 3)).isInstanceOf(IllegalStateException.class);
    }

    @Test
    void promptWrapsProductTextAsData() {
        String prompt = AnswerService.prompt("mug", List.of(
                new SearchResult.Hit(1, "B1", 1.0, "Coffee Mug", "Acme", "", null, "Holds 12 oz"),
                new SearchResult.Hit(2, "B2", 0.5, "Tea Cup", "", "White")));
        assertThat(prompt).isEqualTo("""
                Query: mug
                <products>
                [1] Coffee Mug | brand: Acme | Holds 12 oz
                [2] Tea Cup | colour: White
                </products>""");
    }

    @Test
    void suggestionsAndRandomQueriesComeFromTheLabels() {
        Judgements j = new Judgements(Map.of(
                "phone 11pro max", new Judgements.Judged("test", Map.of("B1", "E")),
                "iphone 11 case", new Judgements.Judged("dev", Map.of()),
                "running shoes", new Judgements.Judged("train", Map.of())));
        assertThat(j.suggest("Phone", 5)).extracting(Judgements.LabelledQuery::query)
                .containsExactly("phone 11pro max", "iphone 11 case");
        assertThat(j.suggest("11 case", 5)).extracting(Judgements.LabelledQuery::query).containsExactly("iphone 11 case");
        assertThat(j.random("test", new Random(1)).orElseThrow().query()).isEqualTo("phone 11pro max");
        assertThat(j.random("nope", new Random(1))).isEmpty();
    }

    @Test
    void streamErrorsGetAnHonestMessage() {
        assertThat(AnswerService.errorMessage(new IllegalArgumentException("query must be 1-300 characters")))
                .isEqualTo("query must be 1-300 characters");
        assertThat(AnswerService.errorMessage(new AnswerService.LlmUnavailableException(new RuntimeException())))
                .contains("Ollama");
        assertThat(AnswerService.errorMessage(new org.springframework.web.client.ResourceAccessException("x")))
                .contains("search backend");
    }
}
