package dev.krank.api;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** Serves the committed evaluation results (evals/results/*.json) to the UI. Read-only, fixed file names. */
@RestController
public class EvalsController {

    private static final Map<String, String> FILES = Map.of(
            "test", "test.json", "devFusion", "dev-fusion.json", "devRerank", "dev-rerank.json");
    private final Path results;
    private final ObjectMapper json;

    public EvalsController(KrankProperties props, ObjectMapper json) {
        this.results = Path.of(props.repoDir(), "evals", "results");
        this.json = json;
    }

    @GetMapping("/api/evals")
    public Map<String, JsonNode> evals() throws IOException {
        Map<String, JsonNode> out = new LinkedHashMap<>();
        for (String key : new String[] {"test", "devFusion", "devRerank"}) {
            Path file = results.resolve(FILES.get(key));
            if (Files.exists(file)) {
                out.put(key, json.readTree(file.toFile()));
            }
        }
        return out;
    }
}
