# Payment Service — Endpoint & Architecture Reference

> **Service:** `payment-service` · **Port:** `8084` · **Base Path:** `/api/payments` · **Database:** `paymentDb` (PostgreSQL) · **Kafka:** Consumer (`ticket-booked`) & Idempotent Producer (`payment-success`, `payment-failed`)

---

## Table of Contents

1. [Service Snapshot & Core Components](#service-snapshot--core-components)
2. [Database Schema & Entity Relationships](#database-schema--entity-relationships)
3. [Endpoints Quick Reference](#endpoints-quick-reference)
4. [Endpoint-by-Endpoint Deep Dive](#endpoint-by-endpoint-deep-dive)
   - [1. Create / Process Payment — `POST /api/payments`](#1-create--process-payment--post-apipayments)
   - [2. Get Payment by ID — `GET /api/payments/{paymentId}`](#2-get-payment-by-id--get-apipaymentspaymentid)
   - [3. Get Payment by Booking ID — `GET /api/payments/booking/{bookingId}`](#3-get-payment-by-booking-id--get-apipaymentsbookingbookingid)
   - [4. Refund Payment — `PUT /api/payments/{paymentId}/refund`](#4-refund-payment--put-apipaymentspaymentidrefund)
   - [5. Actuator Health, Info & Metrics — `/actuator/*`](#5-actuator-health-info--metrics--actuator)
5. [Async Kafka Architecture (Consumer & Idempotent Producer)](#async-kafka-architecture-consumer--idempotent-producer)
6. [Implemented vs. Production-Ready Improvements](#implemented-vs-production-ready-improvements)
7. [Overall Summary & Interview Preparation](#overall-summary--interview-preparation)
   - [Architecture & Execution-Flow Summary](#1-overall-architecture--execution-flow-summary)
   - [Technical Concepts to Revise](#2-important-technical-concepts-to-revise)
   - [18 Potential Interview Questions](#3-18-potential-interview-questions-based-on-this-implementation)

---

## Service Snapshot & Core Components

| Component | File / Location | Role |
| :--- | :--- | :--- |
| **Entry Point** | [PaymentServiceApplication.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/PaymentServiceApplication.java) | Bootstraps Spring Boot (`@SpringBootApplication`, `@EnableFeignClients` though no Feign client is currently defined) |
| **Configuration** | [application.properties](file:///d:/Escape-Project/payment-service/src/main/resources/application.properties), [KafkaTopicProperties.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/config/KafkaTopicProperties.java) | Port `8084`, PostgreSQL `localhost:5000/paymentDb` (UTC timezone), Kafka consumer + idempotent producer (`acks=all`), Actuator (`health,info,metrics`), Spring AI auto-config exclusions |
| **Build & Dependencies** | [pom.xml](file:///d:/Escape-Project/payment-service/pom.xml) | Spring Boot `4.1.0`, Spring Cloud `2025.1.2`, Java 21, Actuator, WebMVC, Data JPA, Validation, Kafka, OpenFeign, PostgreSQL, Lombok, Springdoc `2.8.5` |
| **OpenAPI / Swagger** | [SwaggerConfig.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/config/SwaggerConfig.java) | Cleanly configured OpenAPI metadata for `"Payment Service API"` |
| **Controller** | [PaymentController.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/controller/PaymentController.java) | REST controller (`@RequestMapping("/api/payments")`) exposing 4 endpoints |
| **Service Layer** | [PaymentService.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/service/interfaces/PaymentService.java), [PaymentServiceImpl.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/service/impl/PaymentServiceImpl.java), [TicketBookedEventConsumer.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/service/impl/TicketBookedEventConsumer.java) | Payment state machine, status history audit, Kafka producer & consumer |
| **Entities & Enums** | [Payment.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/entity/Payment.java), [PaymentStatusHistory.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/entity/PaymentStatusHistory.java), [PaymentMethod.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/enums/PaymentMethod.java), [PaymentStatus.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/enums/PaymentStatus.java) | Maps `payment` and `payment_status_history` tables with `@PrePersist` / `@PreUpdate` hooks and `STRING` enums |
| **Repositories** | [PaymentRepository.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/repository/PaymentRepository.java), [PaymentStatusHistoryRepository.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/repository/PaymentStatusHistoryRepository.java) | `findByBookingId`, `existsByBookingId`, and `findByPayment_IdOrderByChangedAtAsc` (unused) |
| **DTOs & Mapper** | [PaymentRequest.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/dto/request/PaymentRequest.java), [PaymentResponse.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/dto/response/PaymentResponse.java), [ApiResponse.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/dto/response/ApiResponse.java), [TicketBookedEvent.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/dto/event/TicketBookedEvent.java), [PaymentSuccessEvent.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/dto/event/PaymentSuccessEvent.java), [PaymentFailedEvent.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/dto/event/PaymentFailedEvent.java), [PaymentMapper.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/mapper/PaymentMapper.java) | Request validation, `@Builder` response/event DTOs, and `@Component` mapper |
| **Exception Handling** | [GlobalExceptionHandler.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/exception/GlobalExceptionHandler.java), [PaymentNotFoundException.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/exception/PaymentNotFoundException.java), [DuplicatePaymentException.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/exception/DuplicatePaymentException.java), [InvalidPaymentStateException.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/exception/InvalidPaymentStateException.java) | `@RestControllerAdvice` cleanly mapping domain errors (`404`, `409`, `400`), validation (`400`), and safe `500` |
| **Tests** | [PaymentServiceApplicationTests.java](file:///d:/Escape-Project/payment-service/src/test/java/com/imagica/paymentservice/PaymentServiceApplicationTests.java) | Default `@SpringBootTest` context load test |

---

## Database Schema & Entity Relationships

```
payment (1) ────────< (N) payment_status_history
  id (PK)                    id (PK)
  booking_id (UNIQUE)        payment_id (FK -> payment.id)
  guest_id                   old_status (STRING, nullable)
  amount NUMERIC(12,2)       new_status (STRING, NOT NULL)
  payment_method (STRING)    changed_at (NOT NULL)
  payment_status (STRING)
  transaction_id
  payment_time
  created_at (NOT NULL, updatable=false)
  updated_at
```

* `Payment` uses `BigDecimal` (`precision = 12, scale = 2`) for currency precision (unlike `ticket-service`'s `Double`).
* `booking_id` has a database `@UniqueConstraint`, enforcing one payment record per booking.
* `@PrePersist` sets `createdAt` and `updatedAt`; `@PreUpdate` updates `updatedAt`.
* Note: `PaymentStatusHistoryRepository.findByPayment_IdOrderByChangedAtAsc(Long paymentId)` is defined for fetching audit history, though no endpoint currently exposes it.

---

## Endpoints Quick Reference

| Method | Path | Purpose | Success Status | Handler Method |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/payments` | Initiate & process a payment for a booking | `201 Created` | `PaymentController.createPayment` |
| `GET` | `/api/payments/{paymentId}` | Fetch payment by primary key ID | `200 OK` / `404` | `PaymentController.getPaymentById` |
| `GET` | `/api/payments/booking/{bookingId}` | Fetch payment by booking ID | `200 OK` / `404` | `PaymentController.getPaymentByBookingId` |
| `PUT` | `/api/payments/{paymentId}/refund` | Refund a `SUCCESS` payment | `200 OK` / `400` / `404` | `PaymentController.refundPayment` |
| `GET` | `/actuator/health` | Service health check | `200 OK` | Spring Boot Actuator |
| `GET` | `/actuator/info` | Application info | `200 OK` | Spring Boot Actuator |
| `GET` | `/actuator/metrics` | JVM/HTTP/Kafka/DB metrics | `200 OK` | Spring Boot Actuator |

*(Note: `README.md` lists earlier planned paths `POST /payments/initiate`, `GET /payments/{id}`, and `PUT /payments/{id}/status`; the actual implemented controller paths are listed above.)*

---

## Endpoint-by-Endpoint Deep Dive

### 1. Create / Process Payment — `POST /api/payments`

#### Overview
Initiates and synchronously processes a payment for a booking within a single `@Transactional` boundary. After Bean Validation checks `PaymentRequest`, `PaymentServiceImpl.createPayment` guards against duplicate payments per `bookingId` (`409 Conflict`), creates the `Payment` in `INITIATED` state, walks it through `PROCESSING` → `SUCCESS` (assigning a random UUID `transactionId`), persists a `PaymentStatusHistory` row for **every** state transition, and publishes a `PaymentSuccessEvent` to Kafka (`payment-success`).

#### 1. Endpoint Details
* **Method & URL:** `POST http://localhost:8084/api/payments`
* **Purpose:** Create and execute a payment for a booking.
* **Headers:** `Content-Type: application/json`
* **Request Body (`PaymentRequest`):**
  * `bookingId` (`Long`, `@NotNull`)
  * `guestId` (`Long`, `@NotNull`)
  * `amount` (`BigDecimal`, `@NotNull`, `@DecimalMin(value = "0.01")`)
  * `paymentMethod` (`PaymentMethod`, `@NotNull` — `UPI` | `CARD` | `NET_BANKING` | `WALLET`)

#### 2. Step-by-Step Internal Execution Flow
1. **Controller & Validation:** `PaymentController.createPayment(@Valid @RequestBody PaymentRequest request)` validates all constraints ([PaymentController.java#L32-L39](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/controller/PaymentController.java#L32-L39)). Invalid enum values (`paymentMethod`) trigger `400 Bad Request` via Jackson; constraint violations trigger `MethodArgumentNotValidException` (`400`).
2. **Duplicate Guard:** Inside `@Transactional`, `PaymentServiceImpl.createPayment` checks `paymentRepository.existsByBookingId(request.getBookingId())` ([PaymentServiceImpl.java#L54-L74](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/service/impl/PaymentServiceImpl.java#L54-L74)). If `true`, throws `DuplicatePaymentException` → `409 Conflict`.
3. **State `INITIATED`:** Builds `Payment` with `paymentStatus = INITIATED`, saves it to `paymentDb` (`@PrePersist` sets `createdAt` & `updatedAt`), and inserts `PaymentStatusHistory` (`null → INITIATED`).
4. **State `PROCESSING` (`processPayment`):** Calls `updatePaymentStatus(payment, INITIATED, PROCESSING)`, saving `payment` and inserting `PaymentStatusHistory` (`INITIATED → PROCESSING`).
5. **Amount Evaluation & Outcome:**
   * Checks `if (payment.getAmount().compareTo(BigDecimal.ZERO) <= 0)` → transitions `PROCESSING → FAILED`, saves history, and publishes `PaymentFailedEvent` to `payment-failed`. *(Unreachable via REST because `@DecimalMin("0.01")` blocks `<= 0`, **but reachable via the Kafka consumer** `processTicketBookedEvent` if `totalAmount <= 0`!)*
   * Otherwise generates `transactionId = UUID.randomUUID().toString()`, sets `paymentTime = LocalDateTime.now()`, transitions `PROCESSING → SUCCESS`, saves history (`PROCESSING → SUCCESS`), and calls `publishPaymentSuccessEvent(payment)`.
6. **Kafka Publish:** `kafkaTemplate.send(kafkaTopicProperties.getPaymentSuccessTopic(), event)` publishes `PaymentSuccessEvent` to `"payment-success"`.
7. **Response:** `PaymentMapper.toResponse(payment)` maps to `PaymentResponse` (`@Builder`) and returns `201 Created` wrapped in `ApiResponse`.

#### 3. Business Logic
```java
if (paymentRepository.existsByBookingId(request.getBookingId())) {
    throw new DuplicatePaymentException(
            "Payment already exists for bookingId: " + request.getBookingId());
}
// ... saves INITIATED + history ...
return processPayment(savedPayment);
```
* **Status Transition Chain (Success Path):**
  1. `null → INITIATED`
  2. `INITIATED → PROCESSING`
  3. `PROCESSING → SUCCESS` (all 3 rows written to `payment_status_history` in one transaction).
* **Validation Gaps:** Does not verify `bookingId` or `guestId` against `ticket-service`/`guest-service` (nor verify `amount` matches `ticket_booking.total_price`). Payment gateway execution is simulated locally via `UUID.randomUUID()`.

#### 4. Database Interaction
* **Database:** `paymentDb` (PostgreSQL)
* **Operations (Success Path):**
  1. `SELECT 1 FROM payment WHERE booking_id = ?` (`existsByBookingId`)
  2. `INSERT INTO payment (...)` (`INITIATED`)
  3. `INSERT INTO payment_status_history (old_status=NULL, new_status='INITIATED', ...)`
  4. `UPDATE payment SET payment_status='PROCESSING' ...` + `INSERT INTO payment_status_history ('INITIATED' -> 'PROCESSING')`
  5. `UPDATE payment SET payment_status='SUCCESS', transaction_id=?, payment_time=? ...` + `INSERT INTO payment_status_history ('PROCESSING' -> 'SUCCESS')`

#### 5. Sample Request & Response
**Request (`POST http://localhost:8084/api/payments`):**
```json
{
  "bookingId": 1,
  "guestId": 1,
  "amount": 100.00,
  "paymentMethod": "UPI"
}
```
**Response (`201 Created`):**
```json
{
  "success": true,
  "message": "Payment processed successfully",
  "data": {
    "paymentId": 1,
    "bookingId": 1,
    "guestId": 1,
    "amount": 100.00,
    "paymentMethod": "UPI",
    "paymentStatus": "SUCCESS",
    "transactionId": "9f3d9a8e-7b2a-4c11-9e1d-82a1f4c73b01",
    "paymentTime": "2026-12-17T07:02:15.412",
    "createdAt": "2026-12-17T07:02:15.398",
    "updatedAt": "2026-12-17T07:02:15.412"
  }
}
```

#### 6. Exception Handling
* **Validation Error (`400 Bad Request`):** `GlobalExceptionHandler.handleMethodArgumentNotValid` returns `Map<String, String>` of field errors inside `ApiResponse(false, "Validation failed", errors)`.
* **Duplicate `bookingId` (`409 Conflict`):** `DuplicatePaymentException` handled by `GlobalExceptionHandler.handleDuplicatePayment`.
* **Race Condition on Simultaneous Requests:** If two identical `POST /api/payments` requests pass `existsByBookingId` concurrently, PostgreSQL's unique constraint on `booking_id` rejects the second with `DataIntegrityViolationException`, which falls into `@ExceptionHandler(Exception.class)` and returns `500` (`"An unexpected error occurred"`).

#### 7. Technical Concepts Used
* **`BigDecimal` (`precision = 12, scale = 2`) for Money:** Avoids floating-point rounding errors inherent in `double`/`float`.
* **JPA Entity Lifecycle Callbacks (`@PrePersist`, `@PreUpdate`):** Automatically maintains `createdAt` and `updatedAt` timestamps in UTC (`hibernate.jdbc.time_zone=UTC`).
* **Audit Trail / State Machine (`PaymentStatusHistory`):** Captures `oldStatus`, `newStatus`, and `changedAt` for every transition.

#### Interview Questions (Create Payment)
1. **Q:** Why does `Payment.amount` use `BigDecimal(12, 2)` instead of `Double`?
   * **A:** Binary floating-point types (`double`/`float`) cannot represent base-10 fractions like `0.10` or `19.99` exactly, causing rounding drift in financial sums. `BigDecimal` mapped to SQL `NUMERIC(12,2)` preserves exact decimal arithmetic.
2. **Q:** In `PaymentServiceImpl.createPayment`, why is `existsByBookingId` alone not sufficient under concurrency?
   * **A:** Two concurrent threads can both get `existsByBookingId == false` (check-then-act race). The database `@UniqueConstraint(columnNames = "booking_id")` guarantees integrity, and catching `DataIntegrityViolationException` in `GlobalExceptionHandler` ensures both sequential and concurrent duplicates return `409 Conflict`.

---

### 2. Get Payment by ID — `GET /api/payments/{paymentId}`

#### Overview
Fetches a single payment record by its primary key `{paymentId}` inside a `@Transactional(readOnly = true)` transaction. If missing, `PaymentServiceImpl` throws `PaymentNotFoundException`, which `GlobalExceptionHandler` maps cleanly to `404 Not Found`.

#### 1. Endpoint Details
* **Method & URL:** `GET http://localhost:8084/api/payments/{paymentId}`
* **Path Parameter:** `paymentId` (`Long`)

#### 2. Step-by-Step Internal Execution Flow
1. `PaymentController.getPaymentById(@PathVariable Long paymentId)` calls `paymentService.getPaymentById(paymentId)` ([PaymentController.java#L41-L46](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/controller/PaymentController.java#L41-L46)).
2. `@Transactional(readOnly = true)` opens a read-only transaction ([PaymentServiceImpl.java#L76-L83](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/service/impl/PaymentServiceImpl.java#L76-L83)).
3. `paymentRepository.findById(paymentId)` queries `payment` by PK, throwing `PaymentNotFoundException` if absent.
4. `paymentMapper.toResponse(payment)` maps to `PaymentResponse` and controller returns `200 OK`.

#### 3. Business Logic
Read-only lookup with domain exception on missing record.

#### 4. Database Interaction
* **Table:** `payment` in `paymentDb` (`SELECT ... FROM payment WHERE id = ?`)

#### 5. Sample Request & Response
**Request:** `GET http://localhost:8084/api/payments/1`

**Response (`200 OK`):** Same `ApiResponse<PaymentResponse>` structure as `POST /api/payments` with `"message": "Payment fetched successfully"`.

**Response when missing (`404 Not Found`):**
```json
{
  "success": false,
  "message": "Payment not found with id: 99",
  "data": null
}
```

#### 6. Exception Handling
* `PaymentNotFoundException` → `404 Not Found` via `GlobalExceptionHandler.handlePaymentNotFound`.

#### 7. Technical Concepts Used
* **`@Transactional(readOnly = true)`:** Skips Hibernate dirty-checking snapshots for better read performance.
* **Domain Exception + `@RestControllerAdvice`:** Keeps controller methods completely free of `if (opt.isPresent())` branching.

#### Interview Questions (Get Payment by ID)
1. **Q:** Compare `PaymentController` + `GlobalExceptionHandler` with `GuestController` / `ShowController`. Which pattern is cleaner and why?
   * **A:** `PaymentController`'s pattern is cleaner: services throw semantic domain exceptions (`PaymentNotFoundException`, `DuplicatePaymentException`, `InvalidPaymentStateException`), `@RestControllerAdvice` maps them consistently (`404`, `409`, `400`), and controllers stay single-path.

---

### 3. Get Payment by Booking ID — `GET /api/payments/booking/{bookingId}`

#### Overview
Looks up the payment associated with a specific ticket booking (`bookingId`) using the derived repository query `findByBookingId`. Because `booking_id` has a unique constraint, each booking has at most one `Payment` record.

#### 1. Endpoint Details
* **Method & URL:** `GET http://localhost:8084/api/payments/booking/{bookingId}`
* **Path Parameter:** `bookingId` (`Long`)

#### 2. Step-by-Step Internal Execution Flow
1. `PaymentController.getPaymentByBookingId(@PathVariable Long bookingId)` calls `paymentService.getPaymentByBookingId(bookingId)` ([PaymentController.java#L48-L53](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/controller/PaymentController.java#L48-L53)).
2. Under `@Transactional(readOnly = true)`, `paymentRepository.findByBookingId(bookingId)` queries `payment` where `booking_id = ?` ([PaymentServiceImpl.java#L85-L92](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/service/impl/PaymentServiceImpl.java#L85-L92)).
3. Throws `PaymentNotFoundException("Payment not found for bookingId: " + bookingId)` if absent (`404`), else returns `200 OK`.

#### 3. Business Logic
Derived query lookup by unique `booking_id` FK reference.

#### 4. Database Interaction
* **Table:** `payment` in `paymentDb` (`SELECT ... FROM payment WHERE booking_id = ?`)

#### 5. Sample Request & Response
**Request:** `GET http://localhost:8084/api/payments/booking/1`

**Response (`200 OK`):** `ApiResponse<PaymentResponse>` with `"message": "Payment fetched successfully"`.

#### 6. Exception Handling
* `PaymentNotFoundException` → `404 Not Found`.

#### 7. Technical Concepts Used
* **Spring Data JPA Derived Query (`findByBookingId`)** backed by a DB unique index on `booking_id`.

#### Interview Questions (Get Payment by Booking ID)
1. **Q:** Why can `findByBookingId` safely return `Optional<Payment>` instead of `List<Payment>`?
   * **A:** Because `@Table(uniqueConstraints = @UniqueConstraint(columnNames = "booking_id"))` guarantees at most one row per `booking_id` in `payment`. (Note: if retry payments after `FAILED` were ever supported, `booking_id` could no longer be unique.)

---

### 4. Refund Payment — `PUT /api/payments/{paymentId}/refund`

#### Overview
Transitions a payment from `SUCCESS` to `REFUNDED` inside `@Transactional` and appends a `SUCCESS → REFUNDED` row to `payment_status_history`. Enforces a strict state-machine guard: attempting to refund a payment in `INITIATED`, `PROCESSING`, `FAILED`, or already `REFUNDED` throws `InvalidPaymentStateException` (`400 Bad Request`).

#### 1. Endpoint Details
* **Method & URL:** `PUT http://localhost:8084/api/payments/{paymentId}/refund`
* **Path Parameter:** `paymentId` (`Long`)
* **Headers / Body:** None.

#### 2. Step-by-Step Internal Execution Flow
1. `PaymentController.refundPayment(@PathVariable Long paymentId)` calls `paymentService.refundPayment(paymentId)` ([PaymentController.java#L55-L60](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/controller/PaymentController.java#L55-L60)).
2. `@Transactional` loads `Payment` by `paymentId` (`404 PaymentNotFoundException` if missing) ([PaymentServiceImpl.java#L94-L113](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/service/impl/PaymentServiceImpl.java#L94-L113)).
3. State guard: `if (payment.getPaymentStatus() != PaymentStatus.SUCCESS)` → throws `InvalidPaymentStateException` (`400 Bad Request`).
4. Sets `payment.setPaymentStatus(PaymentStatus.REFUNDED)`, saves `payment`, and calls `recordStatusChange(updatedPayment, SUCCESS, REFUNDED)`.
5. Returns `200 OK` with updated `PaymentResponse`.

#### 3. Business Logic
```java
if (payment.getPaymentStatus() != PaymentStatus.SUCCESS) {
    throw new InvalidPaymentStateException(
            "Only successful payments can be refunded. Current status: " + payment.getPaymentStatus());
}

PaymentStatus previousStatus = payment.getPaymentStatus();
payment.setPaymentStatus(PaymentStatus.REFUNDED);
Payment updatedPayment = paymentRepository.save(payment);
recordStatusChange(updatedPayment, previousStatus, PaymentStatus.REFUNDED);
```
* **Observation:** Unlike `createPayment` (which publishes `PaymentSuccessEvent` / `PaymentFailedEvent`), `refundPayment` does **not** publish a Kafka refund event and does not integrate with an external payment gateway.

#### 4. Database Interaction
* **Tables:** `payment` (`SELECT`, `UPDATE`), `payment_status_history` (`INSERT` `SUCCESS -> REFUNDED`).

#### 5. Sample Request & Response
**Request:** `PUT http://localhost:8084/api/payments/1/refund`

**Response (`200 OK`):**
```json
{
  "success": true,
  "message": "Payment refunded successfully",
  "data": {
    "paymentId": 1,
    "bookingId": 1,
    "guestId": 1,
    "amount": 100.00,
    "paymentMethod": "UPI",
    "paymentStatus": "REFUNDED",
    "transactionId": "9f3d9a8e-7b2a-4c11-9e1d-82a1f4c73b01",
    "paymentTime": "2026-12-17T07:02:15.412",
    "createdAt": "2026-12-17T07:02:15.398",
    "updatedAt": "2026-12-17T07:05:40.109"
  }
}
```
**Invalid State Response (e.g., refunding twice → `400 Bad Request`):**
```json
{
  "success": false,
  "message": "Only successful payments can be refunded. Current status: REFUNDED",
  "data": null
}
```

#### 6. Exception Handling
* Missing `paymentId` → `404 Not Found` (`PaymentNotFoundException`)
* Status != `SUCCESS` → `400 Bad Request` (`InvalidPaymentStateException`)

#### 7. Technical Concepts Used
* **Domain State Machine Enforcement:** Validates legal state transitions (`SUCCESS → REFUNDED` only) before mutating state.
* **Idempotent Protection via State Check:** Prevents double-refunding a `REFUNDED` payment.

#### Interview Questions (Refund Payment)
1. **Q:** What happens if a client retries `PUT /api/payments/1/refund` because of a network timeout after the first refund succeeded?
   * **A:** The second call sees `paymentStatus == REFUNDED != SUCCESS` and returns `400 Bad Request` (`InvalidPaymentStateException`), preventing double refund. (Optionally, an idempotency key header could return `200 OK` with the already-refunded record.)

---

### 5. Actuator Health, Info & Metrics — `/actuator/*`

Configured in [application.properties#L17-L19](file:///d:/Escape-Project/payment-service/src/main/resources/application.properties#L17-L19):
```properties
management.endpoints.web.exposure.include=health,info,metrics
management.endpoint.health.show-details=when_authorized
```
* `GET /actuator/health` — Reports `{"status": "UP"}` (component details hidden unless authorized, unlike `ticket-service`'s `show-details=always`).
* `GET /actuator/info` & `GET /actuator/metrics` — Exposes JVM, HTTP server, HikariCP, and Kafka client metrics.

---

## Async Kafka Architecture (Consumer & Idempotent Producer)

### 1. Consumer: `TicketBookedEventConsumer` ([TicketBookedEventConsumer.java](file:///d:/Escape-Project/payment-service/src/main/java/com/imagica/paymentservice/service/impl/TicketBookedEventConsumer.java))
```java
@KafkaListener(
        topics = "${app.kafka.topics.ticket-booked}",
        groupId = "${spring.kafka.consumer.group-id}"
)
public void consumeTicketBookedEvent(TicketBookedEvent event) {
    paymentService.processTicketBookedEvent(event);
}
```
* **Flow (`processTicketBookedEvent`):**
  1. Checks **idempotency**: `if (paymentRepository.existsByBookingId(event.getBookingId())) return;` — safely ignores duplicate Kafka redeliveries!
  2. Builds a `Payment` defaulting `paymentMethod = PaymentMethod.UPI` and `amount = BigDecimal.valueOf(event.getTotalAmount())`.
  3. Saves `INITIATED`, then runs `processPayment(savedPayment)` (`PROCESSING` → `SUCCESS` or `FAILED` if `amount <= 0`), publishing `PaymentSuccessEvent` or `PaymentFailedEvent`.
* **Deserialization Config (`application.properties`):**
  * `spring.json.trusted.packages=com.imagica.paymentservice.dto.event`
  * `spring.json.use.type.headers=false`
  * `spring.json.value.default.type=com.imagica.paymentservice.dto.event.TicketBookedEvent`
* **Critical System-Wide Topic Mismatch:** `payment-service` listens on **`ticket-booked`**, while `ticket-service` currently sends to **`ticket-events`**. Until one side is aligned, automatic event-driven payment will not trigger when `POST /api/tickets/book` is called.

### 2. Idempotent Kafka Producer (`application.properties` & `PaymentServiceImpl`)
```properties
spring.kafka.producer.acks=all
spring.kafka.producer.retries=3
spring.kafka.producer.properties.enable.idempotence=true
```
* `acks=all` + `retries=3` + `enable.idempotence=true` guarantees the broker leader and all in-sync replicas acknowledge the write without producing duplicate messages on producer retries.
* Publishes:
  * `PaymentSuccessEvent` → topic `payment-success`
  * `PaymentFailedEvent` → topic `payment-failed`

---

## Implemented vs. Production-Ready Improvements

| Area | What Is Implemented Today | What Should Be Improved for Production |
| :--- | :--- | :--- |
| **Kafka Topic Integration** | Consumes `ticket-booked` (while `ticket-service` sends to `ticket-events`); produces `payment-success` / `payment-failed` (nobody consumes them yet) | Align topic names (`ticket-booked`) and add consumers in `ticket-service` to update booking status (`CONFIRMED` / `CANCELLED`) |
| **Dual-Write Reliability** | Calls `kafkaTemplate.send()` directly inside `@Transactional` without waiting for broker ack or using an Outbox | Use **Transactional Outbox Pattern** so DB commit and Kafka event publication are atomic |
| **Concurrency on Duplicate Check** | `existsByBookingId` + DB `@UniqueConstraint`; concurrent duplicate hits `500` | Catch `DataIntegrityViolationException` in `GlobalExceptionHandler` → return `409 Conflict` |
| **Refund Event & Gateway** | `refundPayment` updates `paymentDb` only; no Kafka event or gateway call | Publish `PaymentRefundedEvent`, integrate real payment gateway webhooks, and handle async settlement |
| **Retry on Failed Payments** | `booking_id` is `UNIQUE`, so a `FAILED` payment blocks any retry for that booking | Replace single unique `booking_id` with a partial unique index (`WHERE payment_status = 'SUCCESS'`) or separate payment-attempt records |
| **Null Guard in Consumer** | `BigDecimal.valueOf(event.getTotalAmount())` throws NPE if `totalAmount` is `null` | Validate incoming `TicketBookedEvent` fields and configure Kafka `DefaultErrorHandler` + Dead Letter Topic (DLT) |
| **Unused Scaffolding** | `@EnableFeignClients` with no Feign clients; `findByPayment_IdOrderByChangedAtAsc` unused; only `contextLoads()` test | Expose `GET /api/payments/{id}/history`, remove unused Feign dependency if unneeded, and write unit + MockMvc + Kafka tests |

---

## Overall Summary & Interview Preparation

### 1. Overall Architecture & Execution-Flow Summary
`payment-service` is a Spring Boot (`4.1.0`, Java 21) microservice on port `8084` owning `payment` and `payment_status_history` in PostgreSQL (`paymentDb`, UTC timezone). It is the cleanest service structurally in the repository: it uses `BigDecimal` for monetary amounts, JPA `@PrePersist`/`@PreUpdate` auditing, `STRING` enums, `@Builder` DTOs, a dedicated `GlobalExceptionHandler` with custom domain exceptions (`404`, `409`, `400`, safe `500`), idempotent Kafka producer settings (`acks=all`, `enable.idempotence=true`), and an idempotent Kafka consumer (`existsByBookingId`) implementing a full payment status history audit trail.

### 2. Important Technical Concepts to Revise
* Financial precision in Java & SQL (`BigDecimal` + `NUMERIC(12, 2)`, avoiding `double`)
* Payment state machine & immutable audit logging (`INITIATED → PROCESSING → SUCCESS / FAILED → REFUNDED`)
* Idempotency in both REST APIs (`existsByBookingId`, unique constraints) and Kafka consumers (`processTicketBookedEvent`)
* Kafka producer durability guarantees (`acks=all`, `retries`, `enable.idempotence=true`)
* JPA `@PrePersist` / `@PreUpdate` lifecycle hooks and UTC timezone alignment (`hibernate.jdbc.time_zone=UTC`)
* Custom domain exception hierarchies mapped cleanly in `@RestControllerAdvice`

### 3. 18 Potential Interview Questions (Based on This Implementation)

1. **Trace everything that happens inside `paymentDb` and Kafka when `POST /api/payments` succeeds.**
   * *Answer:* `existsByBookingId` checks for duplicates (`409` if found), `Payment` is saved as `INITIATED` (+ history `null → INITIATED`), updated to `PROCESSING` (+ history), assigned a UUID `transactionId` and `paymentTime`, updated to `SUCCESS` (+ history), and `PaymentSuccessEvent` is sent to Kafka topic `payment-success`.
2. **Why is `amount` validated with `@DecimalMin("0.01")` in `PaymentRequest`, yet `processPayment` ALSO checks `amount <= 0`?**
   * *Answer:* `@DecimalMin` only runs on HTTP REST requests (`@Valid PaymentRequest`). `processPayment` is also invoked by `TicketBookedEventConsumer.processTicketBookedEvent`, where a `TicketBookedEvent` from Kafka bypasses Bean Validation—making the `amount <= 0` branch reachable via Kafka to emit `PaymentFailedEvent`.
3. **How does `payment-service` make its Kafka consumer idempotent?**
   * *Answer:* `TicketBookedEventConsumer` delegates to `processTicketBookedEvent`, which checks `paymentRepository.existsByBookingId(event.getBookingId())` before creating a `Payment` and ignores duplicate events, backed by the DB unique constraint on `booking_id`.
4. **What do `acks=all`, `retries=3`, and `enable.idempotence=true` achieve on the Kafka producer?**
   * *Answer:* `acks=all` ensures the partition leader and all in-sync replicas persist the record; `retries=3` retries transient network errors; `enable.idempotence=true` attaches a Producer ID + sequence number so broker retries never write duplicate `PaymentSuccessEvent` records.
5. **Why does `application.properties` set `spring.jpa.properties.hibernate.jdbc.time_zone=UTC`?**
   * *Answer:* It forces Hibernate to bind `LocalDateTime` / timestamp parameters in UTC when communicating with PostgreSQL, preventing timezone drift across servers running in different local timezones.
6. **How do `@PrePersist` and `@PreUpdate` on `Payment` work compared to manual timestamps in `GuestService`?**
   * *Answer:* JPA automatically invokes `@PrePersist` before `INSERT` (setting `createdAt` & `updatedAt`) and `@PreUpdate` before `UPDATE` (refreshing `updatedAt`), keeping timestamp boilerplate out of `PaymentServiceImpl`.
7. **Notice `Payment.createdAt` has `updatable = false`. Why is that important?**
   * *Answer:* It tells Hibernate to omit `created_at` from generated `UPDATE` SQL statements so an entity update or `merge` can never accidentally overwrite the original creation timestamp.
8. **Why does `PaymentStatusHistory` use `FetchType.LAZY` on `@ManyToOne private Payment payment`?**
   * *Answer:* When querying history rows, JPA avoids eagerly joining/loading the full `Payment` entity unless explicitly accessed, reducing unnecessary data transfer.
9. **What happens if two concurrent `POST /api/payments` requests arrive at the exact same millisecond for the same `bookingId`?**
   * *Answer:* Both can pass `existsByBookingId`, one inserts, and the second hits PostgreSQL's `UNIQUE(booking_id)` constraint (`DataIntegrityViolationException`), currently returning `500` because `GlobalExceptionHandler` doesn't catch `DataIntegrityViolationException` yet.
10. **How does `refundPayment` enforce the payment state machine?**
    * *Answer:* It requires `payment.getPaymentStatus() == PaymentStatus.SUCCESS`. Any other state (`INITIATED`, `PROCESSING`, `FAILED`, `REFUNDED`) throws `InvalidPaymentStateException` mapped to `400 Bad Request`.
11. **What limitation does `@UniqueConstraint(columnNames = "booking_id")` create if a payment fails and the user wants to retry paying for the same booking?**
    * *Answer:* Because `FAILED` still occupies the single `booking_id` row, a subsequent `POST /api/payments` for that `bookingId` triggers `DuplicatePaymentException` (`409`). Supporting retries requires allowing multiple attempts per booking (or updating the failed attempt / using a partial unique index on `SUCCESS`).
12. **Why does `PaymentServiceApplication` have `@EnableFeignClients` and `spring.autoconfigure.exclude` for OpenAI classes?**
    * *Answer:* `pom.xml` includes `spring-cloud-starter-openfeign` (likely reserved for future booking/guest verification), and Spring AI auto-configurations on the transitive/BOM classpath were explicitly excluded in `application.properties` so startup doesn't fail looking for an OpenAI API key.
13. **What happens if `TicketBookedEvent` arrives with `totalAmount == null`?**
    * *Answer:* `BigDecimal.valueOf(event.getTotalAmount())` unboxes `Double` to `double`, throwing a `NullPointerException`—and without a Kafka error handler/DLT, the consumer will keep retrying that poison pill message.
14. **Why is `PaymentServiceImpl.publishPaymentSuccessEvent` vulnerable to the dual-write problem?**
    * *Answer:* The DB transaction commits separately from `kafkaTemplate.send()`, which is asynchronous (`CompletableFuture` is not awaited) and non-transactional with PostgreSQL. Using the Outbox pattern guarantees atomicity.
15. **How does `GlobalExceptionHandler` in `payment-service` protect against information leakage compared to `guest-service`?**
    * *Answer:* On unexpected `Exception.class`, `payment-service` logs the full stack trace server-side (`logger.error("Unexpected error", ex)`) and returns `"An unexpected error occurred"` to the client instead of exposing `ex.getMessage()`.
16. **Why does `application.properties` set `management.endpoint.health.show-details=when_authorized`?**
    * *Answer:* Unauthenticated callers only see `{"status":"UP"}` without exposing internal DB/disk/broker details, following production security best practices.
17. **What topic discrepancy prevents `ticket-service` → `payment-service` integration from firing automatically right now?**
    * *Answer:* `ticket-service` sends `TicketBookedEvent` to `"ticket-events"`, while `payment-service` subscribes to `"ticket-booked"`.
18. **Why does `PaymentMapper` use `@Component` (Spring bean) whereas `GuestMapper` and `ShowMapper` use `public static` methods?**
    * *Answer:* Making `PaymentMapper` a Spring bean enables dependency injection (making it mockable in unit tests and extensible if mapping later requires injected helpers/config), whereas static mappers cannot be mocked or injected cleanly.
