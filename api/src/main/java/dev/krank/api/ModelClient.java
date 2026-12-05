package dev.krank.api;

import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

/** Calls the local Python model server (`make serve`) for query embeddings and cross-encoder scores. */
@Component
public class ModelClient {

    private final RestClient http;
    private final ObjectMapper json;

    public ModelClient(KrankProperties props, RestClient.Builder builder, ObjectMapper json) {
        this.http = builder.baseUrl(props.modelUrl()).build();
        this.json = json;
    }

    /** Serialised up front so the request carries Content-Length (the model server does not accept chunked bodies). */
    private byte[] bytes(Object body) {
        try {
            return json.writeValueAsBytes(body);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("could not serialise model request", e);
        }
    }

    record EmbedResponse(List<List<Float>> vectors) {
    }

    record RerankResponse(List<Double> scores) {
    }

    /** `search` is the query to retrieve with; `exclude` holds title phrases the shopper does not want. */
    public record Understood(String search, List<String> exclude) {
    }

    record Health(List<String> rerankers, Boolean understand) {
    }

    private volatile Health health;
    private volatile long healthAt;

    /** What the model server can do (rerankers, query understanding); cached for 30 s once reachable. */
    Health health() {
        long now = System.currentTimeMillis();
        if (health == null || now - healthAt > 30_000) {
            try {
                Health h = http.get().uri("/health").retrieve().body(Health.class);
                if (h == null) {
                    return new Health(List.of(), false);
                }
                health = h;
                healthAt = now;
            } catch (RuntimeException e) {
                return new Health(List.of(), false); // not cached: the model server may still be starting
            }
        }
        return health;
    }

    public boolean available(SearchMethod method) {
        Health h = health();
        if (method.reranks()) {
            return h.rerankers() != null && h.rerankers().contains(method.reranker());
        }
        return !method.understands() || Boolean.TRUE.equals(h.understand());
    }

    public float[] embed(String query) {
        EmbedResponse response = http.post().uri("/embed").contentType(MediaType.APPLICATION_JSON)
                .body(bytes(Map.of("texts", List.of(query)))).retrieve().body(EmbedResponse.class);
        if (response == null || response.vectors() == null || response.vectors().size() != 1) {
            throw new IllegalStateException("model server returned no embedding");
        }
        List<Float> values = response.vectors().get(0);
        float[] vector = new float[values.size()];
        for (int i = 0; i < vector.length; i++) {
            vector[i] = values.get(i);
        }
        return vector;
    }

    public Understood understand(String query) {
        Understood response = http.post().uri("/understand").contentType(MediaType.APPLICATION_JSON)
                .body(bytes(Map.of("query", query))).retrieve().body(Understood.class);
        if (response == null || response.search() == null || response.search().isBlank()) {
            throw new IllegalStateException("model server returned no understanding");
        }
        return new Understood(response.search(), response.exclude() == null ? List.of() : response.exclude());
    }

    public List<Double> rerank(String query, List<String> texts, String model) {
        RerankResponse response = http.post().uri("/rerank").contentType(MediaType.APPLICATION_JSON)
                .body(bytes(Map.of("query", query, "texts", texts, "model", model))).retrieve().body(RerankResponse.class);
        if (response == null || response.scores() == null || response.scores().size() != texts.size()) {
            throw new IllegalStateException("model server returned the wrong number of scores");
        }
        return response.scores();
    }
}
