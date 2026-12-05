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

    public List<Double> rerank(String query, List<String> texts) {
        RerankResponse response = http.post().uri("/rerank").contentType(MediaType.APPLICATION_JSON)
                .body(bytes(Map.of("query", query, "texts", texts))).retrieve().body(RerankResponse.class);
        if (response == null || response.scores() == null || response.scores().size() != texts.size()) {
            throw new IllegalStateException("model server returned the wrong number of scores");
        }
        return response.scores();
    }
}
