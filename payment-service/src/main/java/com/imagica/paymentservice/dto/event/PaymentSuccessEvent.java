package com.imagica.paymentservice.dto.event;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.time.LocalDateTime;

@Getter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PaymentSuccessEvent {

    private Long paymentId;
    private Long bookingId;
    private Long guestId;
    private BigDecimal amount;
    private String transactionId;
    private LocalDateTime paymentTime;
}
