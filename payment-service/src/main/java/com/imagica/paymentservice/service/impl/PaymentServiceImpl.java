package com.imagica.paymentservice.service.impl;

import com.imagica.paymentservice.config.KafkaTopicProperties;
import com.imagica.paymentservice.dto.event.PaymentFailedEvent;
import com.imagica.paymentservice.dto.event.PaymentSuccessEvent;
import com.imagica.paymentservice.dto.event.TicketBookedEvent;
import com.imagica.paymentservice.dto.request.PaymentRequest;
import com.imagica.paymentservice.dto.response.PaymentResponse;
import com.imagica.paymentservice.entity.Payment;
import com.imagica.paymentservice.entity.PaymentStatusHistory;
import com.imagica.paymentservice.enums.PaymentMethod;
import com.imagica.paymentservice.enums.PaymentStatus;
import com.imagica.paymentservice.exception.DuplicatePaymentException;
import com.imagica.paymentservice.exception.InvalidPaymentStateException;
import com.imagica.paymentservice.exception.PaymentNotFoundException;
import com.imagica.paymentservice.mapper.PaymentMapper;
import com.imagica.paymentservice.repository.PaymentRepository;
import com.imagica.paymentservice.repository.PaymentStatusHistoryRepository;
import com.imagica.paymentservice.service.interfaces.PaymentService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.UUID;

@Service
public class PaymentServiceImpl implements PaymentService {

    private static final Logger logger = LoggerFactory.getLogger(PaymentServiceImpl.class);

    private final PaymentRepository paymentRepository;
    private final PaymentStatusHistoryRepository paymentStatusHistoryRepository;
    private final PaymentMapper paymentMapper;
    private final KafkaTemplate<String, Object> kafkaTemplate;
    private final KafkaTopicProperties kafkaTopicProperties;

    public PaymentServiceImpl(PaymentRepository paymentRepository,
                              PaymentStatusHistoryRepository paymentStatusHistoryRepository,
                              PaymentMapper paymentMapper,
                              KafkaTemplate<String, Object> kafkaTemplate,
                              KafkaTopicProperties kafkaTopicProperties) {
        this.paymentRepository = paymentRepository;
        this.paymentStatusHistoryRepository = paymentStatusHistoryRepository;
        this.paymentMapper = paymentMapper;
        this.kafkaTemplate = kafkaTemplate;
        this.kafkaTopicProperties = kafkaTopicProperties;
    }

    @Override
    @Transactional
    public PaymentResponse createPayment(PaymentRequest request) {
        logger.info("Creating payment for bookingId={}", request.getBookingId());

        if (paymentRepository.existsByBookingId(request.getBookingId())) {
            throw new DuplicatePaymentException(
                    "Payment already exists for bookingId: " + request.getBookingId());
        }

        Payment payment = new Payment();
        payment.setBookingId(request.getBookingId());
        payment.setGuestId(request.getGuestId());
        payment.setAmount(request.getAmount());
        payment.setPaymentMethod(request.getPaymentMethod());
        payment.setPaymentStatus(PaymentStatus.INITIATED);

        Payment savedPayment = paymentRepository.save(payment);
        recordStatusChange(savedPayment, null, PaymentStatus.INITIATED);

        return processPayment(savedPayment);
    }

    @Override
    @Transactional(readOnly = true)
    public PaymentResponse getPaymentById(Long paymentId) {
        logger.info("Fetching payment by id={}", paymentId);
        Payment payment = paymentRepository.findById(paymentId)
                .orElseThrow(() -> new PaymentNotFoundException("Payment not found with id: " + paymentId));
        return paymentMapper.toResponse(payment);
    }

    @Override
    @Transactional(readOnly = true)
    public PaymentResponse getPaymentByBookingId(Long bookingId) {
        logger.info("Fetching payment by bookingId={}", bookingId);
        Payment payment = paymentRepository.findByBookingId(bookingId)
                .orElseThrow(() -> new PaymentNotFoundException("Payment not found for bookingId: " + bookingId));
        return paymentMapper.toResponse(payment);
    }

    @Override
    @Transactional
    public PaymentResponse refundPayment(Long paymentId) {
        logger.info("Processing refund for paymentId={}", paymentId);

        Payment payment = paymentRepository.findById(paymentId)
                .orElseThrow(() -> new PaymentNotFoundException("Payment not found with id: " + paymentId));

        if (payment.getPaymentStatus() != PaymentStatus.SUCCESS) {
            throw new InvalidPaymentStateException(
                    "Only successful payments can be refunded. Current status: " + payment.getPaymentStatus());
        }

        PaymentStatus previousStatus = payment.getPaymentStatus();
        payment.setPaymentStatus(PaymentStatus.REFUNDED);
        Payment updatedPayment = paymentRepository.save(payment);
        recordStatusChange(updatedPayment, previousStatus, PaymentStatus.REFUNDED);

        return paymentMapper.toResponse(updatedPayment);
    }

    @Override
    @Transactional
    public void processTicketBookedEvent(TicketBookedEvent event) {
        logger.info("Processing TicketBookedEvent for bookingId={}", event.getBookingId());

        if (paymentRepository.existsByBookingId(event.getBookingId())) {
            logger.warn("Duplicate TicketBookedEvent ignored for bookingId={}", event.getBookingId());
            return;
        }

        Payment payment = new Payment();
        payment.setBookingId(event.getBookingId());
        payment.setGuestId(event.getGuestId());
        payment.setAmount(BigDecimal.valueOf(event.getTotalAmount()));
        payment.setPaymentMethod(PaymentMethod.UPI);
        payment.setPaymentStatus(PaymentStatus.INITIATED);

        Payment savedPayment = paymentRepository.save(payment);
        recordStatusChange(savedPayment, null, PaymentStatus.INITIATED);
        processPayment(savedPayment);
    }

    private PaymentResponse processPayment(Payment payment) {
        PaymentStatus initiatedStatus = payment.getPaymentStatus();
        updatePaymentStatus(payment, initiatedStatus, PaymentStatus.PROCESSING);

        if (payment.getAmount().compareTo(BigDecimal.ZERO) <= 0) {
            updatePaymentStatus(payment, PaymentStatus.PROCESSING, PaymentStatus.FAILED);
            publishPaymentFailedEvent(payment, "Invalid payment amount");
            return paymentMapper.toResponse(payment);
        }

        payment.setTransactionId(UUID.randomUUID().toString());
        payment.setPaymentTime(LocalDateTime.now());
        updatePaymentStatus(payment, PaymentStatus.PROCESSING, PaymentStatus.SUCCESS);
        publishPaymentSuccessEvent(payment);

        return paymentMapper.toResponse(payment);
    }

    private void updatePaymentStatus(Payment payment, PaymentStatus oldStatus, PaymentStatus newStatus) {
        payment.setPaymentStatus(newStatus);
        Payment updatedPayment = paymentRepository.save(payment);
        recordStatusChange(updatedPayment, oldStatus, newStatus);
    }

    private void recordStatusChange(Payment payment, PaymentStatus oldStatus, PaymentStatus newStatus) {
        PaymentStatusHistory history = new PaymentStatusHistory();
        history.setPayment(payment);
        history.setOldStatus(oldStatus);
        history.setNewStatus(newStatus);
        history.setChangedAt(LocalDateTime.now());
        paymentStatusHistoryRepository.save(history);
    }

    private void publishPaymentSuccessEvent(Payment payment) {
        PaymentSuccessEvent event = PaymentSuccessEvent.builder()
                .paymentId(payment.getId())
                .bookingId(payment.getBookingId())
                .guestId(payment.getGuestId())
                .amount(payment.getAmount())
                .transactionId(payment.getTransactionId())
                .paymentTime(payment.getPaymentTime())
                .build();

        kafkaTemplate.send(kafkaTopicProperties.getPaymentSuccessTopic(), event);
        logger.info("Published PaymentSuccessEvent for paymentId={}", payment.getId());
    }

    private void publishPaymentFailedEvent(Payment payment, String failureReason) {
        PaymentFailedEvent event = PaymentFailedEvent.builder()
                .paymentId(payment.getId())
                .bookingId(payment.getBookingId())
                .guestId(payment.getGuestId())
                .amount(payment.getAmount())
                .failureReason(failureReason)
                .failedAt(LocalDateTime.now())
                .build();

        kafkaTemplate.send(kafkaTopicProperties.getPaymentFailedTopic(), event);
        logger.info("Published PaymentFailedEvent for paymentId={}", payment.getId());
    }
}
