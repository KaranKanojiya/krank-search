package dev.krank.api;

import java.net.URI;
import java.util.Set;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "krank")
public record KrankProperties(String opensearchUrl, String index, String modelUrl, double bm25Weight, int rerankDepth,
                              String repoDir) {

    private static final Set<String> LOCAL_HOSTS = Set.of("localhost", "127.0.0.1", "::1", "[::1]");

    public KrankProperties {
        requireLocalOrHttps("krank.opensearch-url", opensearchUrl);
        requireLocalOrHttps("krank.model-url", modelUrl);
        if (bm25Weight < 0 || bm25Weight > 1) {
            throw new IllegalArgumentException("krank.bm25-weight must be between 0 and 1");
        }
        if (rerankDepth < 1 || rerankDepth > 100) {
            throw new IllegalArgumentException("krank.rerank-depth must be 1-100");
        }
    }

    /** OpenSearch and the model server run without auth: plain HTTP is allowed on this machine only. */
    static void requireLocalOrHttps(String name, String url) {
        URI uri = URI.create(url);
        if ("https".equals(uri.getScheme())) {
            return;
        }
        if (!"http".equals(uri.getScheme()) || !LOCAL_HOSTS.contains(uri.getHost())) {
            throw new IllegalArgumentException(name + " must be https, or http on localhost: " + url);
        }
    }
}
