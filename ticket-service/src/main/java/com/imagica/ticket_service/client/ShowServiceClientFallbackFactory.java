package com.imagica.ticket_service.client;

import com.imagica.ticket_service.exception.ServiceUnavailableException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.cloud.openfeign.FallbackFactory;
import org.springframework.stereotype.Component;

@Component
public class ShowServiceClientFallbackFactory implements FallbackFactory<ShowServiceClient> {

    private static final Logger logger = LoggerFactory.getLogger(ShowServiceClientFallbackFactory.class);

    @Override
    public ShowServiceClient create(Throwable cause) {
        return (id, ticketCount) -> {
            logger.warn("Show Service call failed for scheduleId={}, ticketCount={}: {}",
                    id, ticketCount, cause.toString());
            throw new ServiceUnavailableException(
                    "Show Service is unavailable. Please try again later.");
        };
    }
}
