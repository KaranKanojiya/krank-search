package dev.krank.api;

import java.util.List;

/**
 * Narrows a search. `brand` and `color` are exact facet filters (UI chips, not evaluated); `exclude` holds
 * title phrases removed by query understanding, mirroring python/src/krank/search.py `exclusions`.
 */
public record Filters(String brand, String color, List<String> exclude) {

    public static final Filters NONE = new Filters(null, null, List.of());
    static final int MAX_FACET_CHARS = 100;

    public Filters {
        brand = clean(brand);
        color = clean(color);
        exclude = exclude == null ? List.of() : List.copyOf(exclude);
    }

    public Filters withExclude(List<String> phrases) {
        return new Filters(brand, color, phrases);
    }

    public boolean isEmpty() {
        return brand == null && color == null && exclude.isEmpty();
    }

    private static String clean(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String text = value.strip();
        if (text.length() > MAX_FACET_CHARS) {
            throw new IllegalArgumentException("brand and color must be at most " + MAX_FACET_CHARS + " characters");
        }
        return text;
    }
}
