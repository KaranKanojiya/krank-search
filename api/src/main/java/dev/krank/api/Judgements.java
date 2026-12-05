package dev.krank.api;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * Human relevance labels from data/subset (ESCI: E exact, S substitute, C complement, I irrelevant).
 * Used only to annotate results in the UI; ranking never reads them.
 */
@Component
public class Judgements {

    public record Judged(String split, Map<String, String> labels) {
    }

    private static final Logger log = LoggerFactory.getLogger(Judgements.class);
    private final Map<String, Judged> byQuery = new HashMap<>();

    @Autowired
    public Judgements(KrankProperties props, ObjectMapper json) {
        Path subset = Path.of(props.repoDir(), "data", "subset");
        Path queries = subset.resolve("queries.jsonl");
        Path qrels = subset.resolve("qrels.jsonl");
        if (!Files.exists(queries) || !Files.exists(qrels)) {
            log.info("no labels at {} (run `make subset`); results will not be annotated", subset.toAbsolutePath());
            return;
        }
        Map<String, Map<String, String>> labelsById = new HashMap<>();
        for (JsonNode row : read(json, qrels)) {
            labelsById.computeIfAbsent(row.get("query_id").asText(), k -> new HashMap<>())
                    .put(row.get("product_id").asText(), row.get("label").asText());
        }
        for (JsonNode row : read(json, queries)) {
            Map<String, String> labels = labelsById.getOrDefault(row.get("query_id").asText(), Map.of());
            byQuery.put(normalise(row.get("query").asText()), new Judged(row.get("split").asText(), labels));
        }
        log.info("loaded labels for {} queries", byQuery.size());
    }

    Judgements(Map<String, Judged> byQuery) {
        this.byQuery.putAll(byQuery);
    }

    public Optional<Judged> lookup(String query) {
        return Optional.ofNullable(byQuery.get(normalise(query)));
    }

    public SearchResult annotate(SearchResult result) {
        return lookup(result.query()).map(j -> {
            List<SearchResult.Hit> hits = result.hits().stream().map(h -> new SearchResult.Hit(h.rank(), h.productId(),
                    h.score(), h.title(), h.brand(), h.color(), j.labels().getOrDefault(h.productId(), "unjudged"))).toList();
            return new SearchResult(result.query(), result.method(), result.tookMs(), j.split(),
                    ndcgAt10(hits.stream().map(SearchResult.Hit::label).toList(), j.labels().values()), hits);
        }).orElse(result);
    }

    private static final Map<String, Double> GAINS = Map.of("E", 1.0, "S", 0.1, "C", 0.01, "I", 0.0);

    static double ndcgAt10(List<String> ranked, java.util.Collection<String> allLabels) {
        double ideal = dcg(allLabels.stream().map(l -> GAINS.getOrDefault(l, 0.0))
                .sorted(java.util.Comparator.reverseOrder()).limit(10).toList());
        if (ideal == 0) {
            return 0.0;
        }
        double actual = dcg(ranked.stream().limit(10).map(l -> GAINS.getOrDefault(l, 0.0)).toList());
        return Math.round(actual / ideal * 10000) / 10000.0;
    }

    private static double dcg(List<Double> gains) {
        double sum = 0;
        for (int i = 0; i < gains.size(); i++) {
            sum += gains.get(i) / (Math.log(i + 2) / Math.log(2));
        }
        return sum;
    }

    static String normalise(String query) {
        return query.strip().replaceAll("\\s+", " ");
    }

    private static List<JsonNode> read(ObjectMapper json, Path path) {
        try (var lines = Files.lines(path)) {
            return lines.filter(l -> !l.isBlank()).map(l -> {
                try {
                    return json.readTree(l);
                } catch (IOException e) {
                    throw new UncheckedIOException(e);
                }
            }).toList();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
