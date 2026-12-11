package com.imagica.paymentservice.repository;

import com.imagica.paymentservice.entity.PaymentStatusHistory;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface PaymentStatusHistoryRepository extends JpaRepository<PaymentStatusHistory, Long> {

    List<PaymentStatusHistory> findByPayment_IdOrderByChangedAtAsc(Long paymentId);
}
