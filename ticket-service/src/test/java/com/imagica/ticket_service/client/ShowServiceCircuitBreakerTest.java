package com.imagica.ticket_service.client;

import com.imagica.ticket_service.exception.ServiceUnavailableException;
import io.github.resilience4j.circuitbreaker.CircuitBreaker;
import io.github.resilience4j.circuitbreaker.CircuitBreakerRegistry;
import io.github.resilience4j.retry.Retry;
import io.github.resilience4j.retry.RetryRegistry;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ShowServiceCircuitBreakerTest {

    @Autowired
    private ShowServiceClient showServiceClient;

    @Autowired
    private CircuitBreakerRegistry circuitBreakerRegistry;

    @Autowired
    private RetryRegistry retryRegistry;

    @Autowired
    private MockMvc mockMvc;

    @Test
    void circuitOpensWhenShowServiceIsDown() {
        for (int attempt = 0; attempt < 5; attempt++) {
            assertThrows(ServiceUnavailableException.class,
                    () -> showServiceClient.bookSeats(1L, 1));
        }

        CircuitBreaker circuitBreaker = circuitBreakerRegistry.circuitBreaker("show-service");
        assertEquals(CircuitBreaker.State.OPEN, circuitBreaker.getState());

        assertThrows(ServiceUnavailableException.class,
                () -> showServiceClient.bookSeats(1L, 1));
    }

    @Test
    void bookSeatsIsNotCoveredByARetryPolicy() {
        boolean retryAttachedToShowService = retryRegistry.getAllRetries().stream()
                .map(Retry::getName)
                .anyMatch("show-service"::equals);
        boolean readRetryConfigured = retryRegistry.getAllRetries().stream()
                .map(Retry::getName)
                .anyMatch("show-service-idempotent-reads"::equals);

        assertFalse(retryAttachedToShowService);
        assertTrue(readRetryConfigured);
    }

    @Test
    void actuatorExposesCircuitBreakerState() throws Exception {
        mockMvc.perform(get("/actuator/circuitbreakers"))
                .andExpect(status().isOk())
                .andExpect(content().string(org.hamcrest.Matchers.containsString("show-service")));
    }
}
