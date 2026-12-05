package dev.krank.api;

import java.util.stream.Collectors;

import org.springframework.ai.tool.annotation.Tool;
import org.springframework.ai.tool.annotation.ToolParam;
import org.springframework.stereotype.Component;

/** MCP tool: lets an AI assistant search the catalogue with the best measured method. */
@Component
public class SearchTools {

    private final SearchService search;

    public SearchTools(SearchService search) {
        this.search = search;
    }

    @Tool(name = "search_products", description = "Search about 85,000 Amazon products (ESCI dataset) for a "
            + "shopping query. Returns ranked products with id, title, brand and colour. Uses hybrid "
            + "BM25 + vector search; a cross-encoder (fine-tuned on ESCI labels when trained) reranks the top 10.")
    public String searchProducts(
            @ToolParam(description = "What the shopper is looking for, e.g. 'running shoes for flat feet'") String query,
            @ToolParam(description = "How many results, 1-20", required = false) Integer size) {
        int n = size == null ? 5 : Math.max(1, Math.min(20, size));
        SearchResult result = search.search(query, search.bestMethod(), n);
        if (result.hits().isEmpty()) {
            return "No products found for: " + result.query();
        }
        return result.hits().stream()
                .map(h -> "%d. %s | brand: %s | colour: %s | id: %s".formatted(
                        h.rank(), h.title(), h.brand().isEmpty() ? "-" : h.brand(),
                        h.color().isEmpty() ? "-" : h.color(), h.productId()))
                .collect(Collectors.joining("\n"));
    }
}
