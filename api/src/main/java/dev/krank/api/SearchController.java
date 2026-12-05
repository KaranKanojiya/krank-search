package dev.krank.api;

import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestClientException;

@RestController
@RequestMapping("/api")
public class SearchController {

    private static final Logger log = LoggerFactory.getLogger(SearchController.class);
    private final SearchService search;
    private final Judgements judgements;

    public SearchController(SearchService search, Judgements judgements) {
        this.search = search;
        this.judgements = judgements;
    }

    @GetMapping("/search")
    public SearchResult search(@RequestParam("q") String query,
                               @RequestParam(defaultValue = "hybrid-minmax") String method,
                               @RequestParam(defaultValue = "10") int size) {
        return judgements.annotate(search.search(query, SearchMethod.fromId(method), size));
    }

    @ExceptionHandler(IllegalArgumentException.class)
    ResponseEntity<Map<String, String>> badRequest(IllegalArgumentException e) {
        return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
    }

    @ExceptionHandler({RestClientException.class, IllegalStateException.class})
    ResponseEntity<Map<String, String>> upstream(RuntimeException e) {
        log.warn("search backend failed: {}", e.toString());
        return ResponseEntity.status(HttpStatus.BAD_GATEWAY)
                .body(Map.of("error", "search backend unavailable (is OpenSearch up and `make serve` running?)"));
    }
}
