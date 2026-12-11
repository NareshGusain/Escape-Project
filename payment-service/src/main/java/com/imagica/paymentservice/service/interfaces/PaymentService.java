package com.imagica.paymentservice.service.interfaces;

import com.imagica.paymentservice.dto.event.TicketBookedEvent;
import com.imagica.paymentservice.dto.request.PaymentRequest;
import com.imagica.paymentservice.dto.response.PaymentResponse;

public interface PaymentService {

    PaymentResponse createPayment(PaymentRequest request);

    PaymentResponse getPaymentById(Long paymentId);

    PaymentResponse getPaymentByBookingId(Long bookingId);

    PaymentResponse refundPayment(Long paymentId);

    void processTicketBookedEvent(TicketBookedEvent event);
}
