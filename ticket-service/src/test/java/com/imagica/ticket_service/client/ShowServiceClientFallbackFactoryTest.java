package com.imagica.ticket_service.client;

import com.imagica.ticket_service.exception.ServiceUnavailableException;
import org.junit.jupiter.api.Test;

import java.net.ConnectException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class ShowServiceClientFallbackFactoryTest {

    private final ShowServiceClientFallbackFactory factory = new ShowServiceClientFallbackFactory();

    @Test
    void fallbackThrowsServiceUnavailableInsteadOfTheOriginalCause() {
        ShowServiceClient client = factory.create(new ConnectException("Connection refused"));

        ServiceUnavailableException ex = assertThrows(ServiceUnavailableException.class,
                () -> client.bookSeats(42L, 2));

        assertEquals("Show Service is unavailable. Please try again later.", ex.getMessage());
    }
}
