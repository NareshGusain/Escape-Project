package com.imagica.paymentservice.service.impl;

import com.imagica.paymentservice.dto.event.TicketBookedEvent;
import com.imagica.paymentservice.service.interfaces.PaymentService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Service;

@Service
public class TicketBookedEventConsumer {

    private static final Logger logger = LoggerFactory.getLogger(TicketBookedEventConsumer.class);

    private final PaymentService paymentService;

    public TicketBookedEventConsumer(PaymentService paymentService) {
        this.paymentService = paymentService;
    }

    @KafkaListener(
            topics = "${app.kafka.topics.ticket-booked}",
            groupId = "${spring.kafka.consumer.group-id}"
    )
    public void consumeTicketBookedEvent(TicketBookedEvent event) {
        logger.info("Received TicketBookedEvent for bookingId={}", event.getBookingId());
        paymentService.processTicketBookedEvent(event);
    }
}
