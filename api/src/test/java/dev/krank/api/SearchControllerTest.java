package dev.krank.api;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(SearchController.class)
class SearchControllerTest {

    @Autowired
    MockMvc mvc;

    @MockitoBean
    SearchService service;

    @MockitoBean
    Judgements judgements;

    @org.junit.jupiter.api.BeforeEach
    void passThroughLabels() {
        when(judgements.annotate(any())).thenAnswer(inv -> inv.getArgument(0));
    }

    @Test
    void returnsHits() throws Exception {
        when(service.search(anyString(), any(), anyInt())).thenReturn(new SearchResult("mug", "hybrid-minmax", 7,
                List.of(new SearchResult.Hit(1, "B0001", 0.9, "Coffee Mug", "Acme", "Blue"))));
        mvc.perform(get("/api/search").param("q", "mug"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.hits[0].productId").value("B0001"))
                .andExpect(jsonPath("$.method").value("hybrid-minmax"));
    }

    @Test
    void unknownMethodIs400() throws Exception {
        mvc.perform(get("/api/search").param("q", "mug").param("method", "magic"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").exists());
    }

    @Test
    void backendDownIs502() throws Exception {
        when(service.search(anyString(), any(), anyInt())).thenThrow(new IllegalStateException("down"));
        mvc.perform(get("/api/search").param("q", "mug")).andExpect(status().isBadGateway());
    }
}
