package dev.krank.api;

import java.util.Arrays;
import java.util.List;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.codec.ServerSentEvent;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestClientException;
import reactor.core.publisher.Flux;

@RestController
@RequestMapping("/api")
public class SearchController {

    private static final Logger log = LoggerFactory.getLogger(SearchController.class);
    static final String LLM_DOWN = "LLM unavailable (is Ollama running with the model pulled? `ollama pull qwen3:4b-instruct`)";
    private final SearchService search;
    private final Judgements judgements;
    private final AnswerService answers;
    private final ModelClient models;
    private final java.util.random.RandomGenerator rng = new java.util.Random();

    public SearchController(SearchService search, Judgements judgements, AnswerService answers, ModelClient models) {
        this.search = search;
        this.judgements = judgements;
        this.answers = answers;
        this.models = models;
    }

    @GetMapping("/search")
    public SearchResult search(@RequestParam("q") String query,
                               @RequestParam(defaultValue = "hybrid-minmax") String method,
                               @RequestParam(defaultValue = "10") int size,
                               @RequestParam(required = false) String brand,
                               @RequestParam(required = false) String color,
                               @RequestParam(defaultValue = "false") boolean explain) {
        Filters filters = new Filters(brand, color, List.of());
        SearchResult result = search.search(query, SearchMethod.fromId(method), size, filters, false, explain);
        return judgements.annotate(result, filters.brand() == null && filters.color() == null);
    }

    /** Every method, whether the running model server supports it, and the best one available. */
    @GetMapping("/methods")
    public Map<String, Object> methods() {
        List<Map<String, Object>> out = Arrays.stream(SearchMethod.values())
                .map(m -> Map.<String, Object>of("id", m.id(), "available", models.available(m))).toList();
        return Map.of("methods", out, "best", search.bestMethod().id());
    }

    @GetMapping("/queries/random")
    public Judgements.LabelledQuery randomQuery(@RequestParam(required = false) String split) {
        return judgements.random(split, rng)
                .orElseThrow(() -> new IllegalArgumentException("no labelled queries (run `make subset`)"));
    }

    @GetMapping("/queries/suggest")
    public List<Judgements.LabelledQuery> suggest(@RequestParam("q") String text,
                                                  @RequestParam(defaultValue = "8") int limit) {
        if (text.length() > SearchService.MAX_QUERY_CHARS || limit < 1 || limit > 20) {
            throw new IllegalArgumentException("q must be at most " + SearchService.MAX_QUERY_CHARS
                    + " characters and limit 1-20");
        }
        return judgements.suggest(text, limit);
    }

    /** "Compare the top 3": a local LLM compares the three best results, citing only them. */
    @GetMapping("/answer")
    public AnswerService.Answer answer(@RequestParam("q") String query,
                                       @RequestParam(required = false) String method,
                                       @RequestParam(required = false) String brand,
                                       @RequestParam(required = false) String color) {
        SearchMethod m = method == null ? search.bestMethod() : SearchMethod.fromId(method);
        return answers.compare(query, m, new Filters(brand, color, List.of()));
    }

    /** Streamed "compare the top 3" (Server-Sent Events); errors arrive as an `error` event. */
    @GetMapping(value = "/answer/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public Flux<ServerSentEvent<Object>> answerStream(@RequestParam("q") String query,
                                                      @RequestParam(required = false) String method,
                                                      @RequestParam(required = false) String brand,
                                                      @RequestParam(required = false) String color) {
        return Flux.defer(() -> {
            SearchMethod m = method == null ? search.bestMethod() : SearchMethod.fromId(method);
            return answers.stream(query, m, new Filters(brand, color, List.of()));
        }).onErrorResume(e -> Flux.just(ServerSentEvent.<Object>builder(Map.of("error", AnswerService.errorMessage(e)))
                .event("error").build()));
    }

    @ExceptionHandler(IllegalArgumentException.class)
    ResponseEntity<Map<String, String>> badRequest(IllegalArgumentException e) {
        return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
    }

    @ExceptionHandler(AnswerService.LlmUnavailableException.class)
    ResponseEntity<Map<String, String>> llmDown(AnswerService.LlmUnavailableException e) {
        log.warn("LLM failed: {}", e.getCause().toString());
        return ResponseEntity.status(HttpStatus.BAD_GATEWAY).body(Map.of("error", LLM_DOWN));
    }

    @ExceptionHandler({RestClientException.class, IllegalStateException.class})
    ResponseEntity<Map<String, String>> upstream(RuntimeException e) {
        log.warn("search backend failed: {}", e.toString());
        return ResponseEntity.status(HttpStatus.BAD_GATEWAY)
                .body(Map.of("error", "search backend unavailable (is OpenSearch up and `make serve` running?)"));
    }
}
