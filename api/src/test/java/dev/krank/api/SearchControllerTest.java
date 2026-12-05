package dev.krank.api;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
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

    @MockitoBean
    AnswerService answers;

    @MockitoBean
    ModelClient models;

    @org.junit.jupiter.api.BeforeEach
    void passThroughLabels() {
        when(judgements.annotate(any(), anyBoolean())).thenAnswer(inv -> inv.getArgument(0));
    }

    @Test
    void returnsHits() throws Exception {
        when(service.search(anyString(), any(), anyInt(), any(), anyBoolean(), anyBoolean())).thenReturn(new SearchResult("mug", "hybrid-minmax", 7,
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
        when(service.search(anyString(), any(), anyInt(), any(), anyBoolean(), anyBoolean())).thenThrow(new IllegalStateException("down"));
        mvc.perform(get("/api/search").param("q", "mug")).andExpect(status().isBadGateway());
    }

    @Test
    void brandFilterReachesTheServiceAndSkipsNdcg() throws Exception {
        when(service.search(anyString(), any(), anyInt(), eq(new Filters("Acme", null, List.of())), anyBoolean(), anyBoolean()))
                .thenReturn(new SearchResult("mug", "bm25", 3, List.of()));
        mvc.perform(get("/api/search").param("q", "mug").param("method", "bm25").param("brand", "Acme"))
                .andExpect(status().isOk());
        org.mockito.Mockito.verify(judgements).annotate(any(), eq(false));
    }

    @Test
    void randomQueryComesFromTheLabels() throws Exception {
        when(judgements.random(eq("test"), any()))
                .thenReturn(java.util.Optional.of(new Judgements.LabelledQuery("phone 11pro max", "test", 16)));
        mvc.perform(get("/api/queries/random").param("split", "test"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.query").value("phone 11pro max"));
    }

    @Test
    void answerDefaultsToTheBestMethod() throws Exception {
        when(service.bestMethod()).thenReturn(SearchMethod.HYBRID_RERANK_ESCI);
        when(answers.compare(eq("mug"), eq(SearchMethod.HYBRID_RERANK_ESCI), any()))
                .thenReturn(new AnswerService.Answer("mug", "hybrid-minmax-rerank-esci", "[1] fits.", List.of(), 5));
        mvc.perform(get("/api/answer").param("q", "mug"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.answer").value("[1] fits."));
    }

    @Test
    void llmDownIs502WithItsOwnMessage() throws Exception {
        when(service.bestMethod()).thenReturn(SearchMethod.HYBRID_RERANK);
        when(answers.compare(anyString(), any(), any()))
                .thenThrow(new AnswerService.LlmUnavailableException(new RuntimeException("refused")));
        mvc.perform(get("/api/answer").param("q", "mug"))
                .andExpect(status().isBadGateway())
                .andExpect(jsonPath("$.error").value(org.hamcrest.Matchers.containsString("Ollama")));
    }

    @Test
    void explainIsPassedThrough() throws Exception {
        when(service.search(anyString(), any(), anyInt(), any(), anyBoolean(), eq(true))).thenReturn(new SearchResult(
                "mug", "bm25", 3, List.of(new SearchResult.Hit(1, "B1", 2.0, "Mug", "", "", null, null,
                        new SearchResult.Scores(2.0, 0.8, null, null)))));
        mvc.perform(get("/api/search").param("q", "mug").param("method", "bm25").param("explain", "true"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.hits[0].scores.vector").value(0.8))
                .andExpect(jsonPath("$.hits[0].scores.fused").doesNotExist());
    }

    @Test
    void streamedAnswerReportsBadInputAsAnErrorEvent() throws Exception {
        var async = mvc.perform(get("/api/answer/stream").param("q", "mug").param("method", "magic"))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.request().asyncStarted())
                .andReturn();
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch(async))
                .andExpect(status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.content()
                        .string(org.hamcrest.Matchers.containsString("event:error")));
    }
}
