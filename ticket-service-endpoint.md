# Ticket Service — Endpoint & Architecture Reference

> **Service:** `ticket-service` · **Port:** `8083` · **Base Path:** `/api/tickets` · **Database:** `ticketDb` (PostgreSQL) · **Communication:** OpenFeign + Resilience4j (`show-service` `:8082`) & Kafka Producer (`ticket-events`)

---

## Table of Contents

1. [Service Snapshot & Core Components](#service-snapshot--core-components)
2. [Database Schema & Entity Relationships](#database-schema--entity-relationships)
3. [Endpoints Quick Reference](#endpoints-quick-reference)
4. [Endpoint-by-Endpoint Deep Dive](#endpoint-by-endpoint-deep-dive)
   - [1. Book Tickets — `POST /api/tickets/book`](#1-book-tickets--post-apiticketsbook)
   - [2. Get Booking by ID — `GET /api/tickets/{bookingId}`](#2-get-booking-by-id--get-apiticketsbookingid)
   - [3. Cancel Booking — `PUT /api/tickets/{bookingId}/cancel`](#3-cancel-booking--put-apiticketsbookingidcancel)
   - [4. Actuator Resilience & Health Endpoints — `/actuator/*`](#4-actuator-resilience--health-endpoints--actuator)
5. [Cross-Service Interaction, Resilience4j & Kafka](#cross-service-interaction-resilience4j--kafka)
6. [Automated Test Suite Breakdown](#automated-test-suite-breakdown)
7. [Implemented vs. Production-Ready Improvements](#implemented-vs-production-ready-improvements)
8. [Overall Summary & Interview Preparation](#overall-summary--interview-preparation)
   - [Architecture & Execution-Flow Summary](#1-overall-architecture--execution-flow-summary)
   - [Technical Concepts to Revise](#2-important-technical-concepts-to-revise)
   - [18 Potential Interview Questions](#3-18-potential-interview-questions-based-on-this-implementation)

---

## Service Snapshot & Core Components

| Component | File / Location | Role |
| :--- | :--- | :--- |
| **Entry Point** | [TicketServiceApplication.java](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/TicketServiceApplication.java) | Bootstraps Spring Boot (`@SpringBootApplication`, `@EnableFeignClients`) |
| **Configuration** | [application.properties](file:///d:/Escape-Project/ticket-service/src/main/resources/application.properties), [application.yml](file:///d:/Escape-Project/ticket-service/src/main/resources/application.yml) | Port `8083`, PostgreSQL `localhost:5000/ticketDb`, Kafka producer (`localhost:9092`), `show.service.base-url`, OpenFeign + Resilience4j policies, Actuator exposure |
| **Build & Dependencies** | [pom.xml](file:///d:/Escape-Project/ticket-service/pom.xml) | Spring Boot `4.0.3`, Spring Cloud `2025.1.0`, Java 21, OpenFeign, Resilience4j CircuitBreaker, Data JPA, Kafka, Actuator, Validation, H2 (test), Springdoc `2.8.5` |
| **OpenAPI / Swagger** | [SwaggerConfig.java](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/config/SwaggerConfig.java) | OpenAPI title `"Ticket Service API"` (description/comment still left over from Guest Service `:8081`) |
| **Controller** | [TicketController.java](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/controller/TicketController.java) | REST controller (`@RequestMapping("/api/tickets")`) exposing 3 booking endpoints |
| **Service Layer** | [TicketService.java](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/service/TicketService.java), [TicketServiceImpl.java](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/service/impl/TicketServiceImpl.java) | Orchestrates seat booking via Feign, persists bookings/tickets/history, publishes Kafka event, handles retrieval & cancellation |
| **Feign + Resilience4j** | [ShowServiceClient.java](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/client/ShowServiceClient.java), [ShowServiceClientFallbackFactory.java](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/client/ShowServiceClientFallbackFactory.java), [FeignResilienceConfig.java](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/config/FeignResilienceConfig.java) | Synchronous client to `show-service`, `CircuitBreakerNameResolver`, and fallback throwing `ServiceUnavailableException` |
| **Entities** | [TicketBooking.java](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/model/TicketBooking.java), [Ticket.java](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/model/Ticket.java), [BookingStatusHistory.java](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/model/BookingStatusHistory.java) | Maps `ticket_booking`, `ticket`, and `booking_status_history` tables |
| **Repositories** | [TicketBookingRepository.java](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/repository/TicketBookingRepository.java), [TicketRepository.java](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/repository/TicketRepository.java), [BookingStatusHistoryRepository.java](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/repository/BookingStatusHistoryRepository.java) | Plain `JpaRepository` interfaces |
| **DTOs** | [TicketBookingRequest.java](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/dto/TicketBookingRequest.java), [TicketBookingResponse.java](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/dto/TicketBookingResponse.java), [TicketBookedEvent.java](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/dto/TicketBookedEvent.java) | Request/response DTOs (Lombok `@Data`) and Kafka event payload |
| **Exception Handling** | [GlobalExceptionHandler.java](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/exception/GlobalExceptionHandler.java), [ServiceUnavailableException.java](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/exception/ServiceUnavailableException.java), [ErrorResponse.java](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/exception/ErrorResponse.java) | `@RestControllerAdvice` mapping `ServiceUnavailableException` → HTTP `503` |
| **Tests** | [ShowServiceCircuitBreakerTest.java](file:///d:/Escape-Project/ticket-service/src/test/java/com/imagica/ticket_service/client/ShowServiceCircuitBreakerTest.java), [ShowServiceClientFallbackFactoryTest.java](file:///d:/Escape-Project/ticket-service/src/test/java/com/imagica/ticket_service/client/ShowServiceClientFallbackFactoryTest.java), [GlobalExceptionHandlerTest.java](file:///d:/Escape-Project/ticket-service/src/test/java/com/imagica/ticket_service/exception/GlobalExceptionHandlerTest.java), [TicketServiceApplicationTests.java](file:///d:/Escape-Project/ticket-service/src/test/java/com/imagica/ticket_service/TicketServiceApplicationTests.java) | Integration + unit tests using H2 (`application-test.properties`) and closed port `127.0.0.1:9` |

---

## Database Schema & Entity Relationships

```
ticket_booking (1) ──────< (N) ticket
  id (PK)                      id (PK)
  guest_id                     booking_id (FK -> ticket_booking.id)
  schedule_id                  seat_number
  ticket_count                 ticket_status (STRING: CREATED | CONFIRMED | CANCELLED)
  total_price
  booking_status (STRING: CREATED | PAYMENT_PENDING | CONFIRMED | CANCELLED)
  created_at
      ▲
      │ (1:N via FK)
booking_status_history
  id (PK)
  booking_id (FK -> ticket_booking.id)
  status (STRING: CREATED | PAYMENT_PENDING | CONFIRMED | CANCELLED)
  updated_at
```

* `TicketBooking.tickets` uses `@OneToMany(mappedBy = "booking", cascade = CascadeType.ALL)` (so saving or updating `TicketBooking` cascades to its `Ticket` rows).
* All status enums (`bookingStatus`, `ticketStatus`, `BookingStatusHistory.status`) use `@Enumerated(EnumType.STRING)`—good practice compared to `guest-service`'s ordinal enum.
* Notice `TicketRepository` is injected in `TicketServiceImpl` via `@Autowired`, even though `Ticket` rows are persisted exclusively through `CascadeType.ALL` on `TicketBooking.tickets` (`TicketRepository` is never called directly).

---

## Endpoints Quick Reference

| Method | Path | Purpose | Success Status | Handler / Source |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/tickets/book` | Reserve seats via Show Service, save booking & tickets, publish Kafka event | `200 OK` | `TicketController.bookTickets` |
| `GET` | `/api/tickets/{bookingId}` | Retrieve booking details and allocated seat numbers | `200 OK` | `TicketController.getBooking` |
| `PUT` | `/api/tickets/{bookingId}/cancel` | Cancel booking & child tickets, record status history | `200 OK` | `TicketController.cancelBooking` |
| `GET` | `/actuator/health` | Service & Resilience4j circuit breaker health | `200 OK` | Spring Boot Actuator |
| `GET` | `/actuator/circuitbreakers` | Live `show-service` circuit breaker state & metrics | `200 OK` | Resilience4j Actuator |
| `GET` | `/actuator/circuitbreakerevents` | Recent circuit breaker events (`ERROR`, `STATE_TRANSITION`, etc.) | `200 OK` | Resilience4j Actuator |
| `GET` | `/actuator/retries` | Configured retry instances (`show-service-idempotent-reads`) | `200 OK` | Resilience4j Actuator |
| `GET` | `/actuator/timelimiters` | Configured time limiter (`show-service` = 2s) | `200 OK` | Resilience4j Actuator |

---

## Endpoint-by-Endpoint Deep Dive

### 1. Book Tickets — `POST /api/tickets/book`

#### Overview
This is the primary orchestration endpoint of the entire theme park system. Rather than wrapping responses in `ApiResponse<T>`, `TicketController.bookTickets` directly returns `TicketBookingResponse` with HTTP `200 OK`. Inside a `@Transactional` service method (`TicketServiceImpl.bookTickets`), it first makes a **synchronous OpenFeign call** to `show-service` (`POST /api/schedules/{id}/book-seats`) protected by a Resilience4j **CircuitBreaker** and **TimeLimiter**. Only if seat reservation succeeds does it persist a `TicketBooking`, child `Ticket` seat rows, and a `BookingStatusHistory` audit entry in `ticketDb`, followed by publishing a `TicketBookedEvent` to Kafka topic `"ticket-events"`.

#### 1. Endpoint Details
* **Method & URL:** `POST http://localhost:8083/api/tickets/book`
* **Purpose:** Reserve seats in `show-service`, create booking & tickets in `ticketDb`, and emit a Kafka booking event.
* **Headers:** `Content-Type: application/json`
* **Request Body (`TicketBookingRequest`):**
  * `guestId` (`Long`) — *Note: no `@NotNull` validation, and `guest-service` is NOT called to verify `guestId` exists.*
  * `scheduleId` (`Long`)
  * `ticketCount` (`Integer`)

#### 2. Step-by-Step Internal Execution Flow
1. **Controller Dispatch:** `TicketController.bookTickets(@RequestBody TicketBookingRequest request)` delegates directly to `ticketService.bookTickets(request)` ([TicketController.java#L23-L26](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/controller/TicketController.java#L23-L26)). *(No `@Valid` check runs.)*
2. **Transaction Start:** Spring AOP opens a local JDBC/JPA transaction on `ticketDb` (`@Transactional` on `TicketServiceImpl.bookTickets`, [TicketServiceImpl.java#L40-L91](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/service/impl/TicketServiceImpl.java#L40-L91)).
3. **Resilient Synchronous Feign Call (`ShowServiceClient.bookSeats`):**
   * `ShowServiceClient` invokes `POST ${show.service.base-url}/api/schedules/{id}/book-seats?ticketCount={n}` (`http://localhost:8082` by default).
   * `FeignResilienceConfig.circuitBreakerNameResolver()` maps the call to circuit breaker ID `"show-service"` ([FeignResilienceConfig.java#L19-L21](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/config/FeignResilienceConfig.java#L19-L21)).
   * Resilience4j enforces the **CircuitBreaker** (`show-service`) and **TimeLimiter** (`2s`), with Feign HTTP timeouts (`connectTimeout=500ms`, `readTimeout=1000ms`). **No Retry** is attached.
   * If `show-service` fails, times out, returns `4xx`/`5xx`, or the circuit is `OPEN`, `ShowServiceClientFallbackFactory` throws `ServiceUnavailableException` ([ShowServiceClientFallbackFactory.java#L15-L21](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/client/ShowServiceClientFallbackFactory.java#L15-L21)), aborting the method before any `ticketDb` insert or Kafka send.
4. **Booking & Ticket Entity Creation:**
   * Builds `TicketBooking` with `bookingStatus = CREATED`, `createdAt = LocalDateTime.now()`, and `totalPrice = request.getTicketCount() * 50.0`.
   * Loops `i = 1..ticketCount`, creating `Ticket` objects with `seatNumber = "S" + i + "-" + System.currentTimeMillis() % 1000` and `ticketStatus = CREATED`.
5. **Persist Booking, Tickets & History (`ticketDb`):**
   * `ticketBookingRepository.save(booking)` inserts into `ticket_booking` and cascades inserts into `ticket` (`CascadeType.ALL`).
   * `bookingStatusHistoryRepository.save(history)` inserts a `CREATED` entry into `booking_status_history`.
6. **Publish Kafka Event (`ticket-events`):**
   * Constructs `TicketBookedEvent(bookingId, guestId, scheduleId, bookedSeats, totalPrice)`.
   * Calls `kafkaTemplate.send("ticket-events", event)` asynchronously (`JsonSerializer` serializes to JSON).
7. **Transaction Commit & Response Mapping:**
   * `mapToResponse(savedBooking)` builds `TicketBookingResponse` (`bookingId`, `seatNumbers`, `bookingStatus`, `totalPrice`) and returns HTTP `200 OK`.

#### 3. Business Logic
```java
showServiceClient.bookSeats(request.getScheduleId(), request.getTicketCount());

TicketBooking booking = new TicketBooking();
booking.setGuestId(request.getGuestId());
booking.setScheduleId(request.getScheduleId());
booking.setTicketCount(request.getTicketCount());
booking.setTotalPrice(request.getTicketCount() * 50.0); // Assuming 50.0 per ticket
booking.setBookingStatus(TicketBooking.BookingStatus.CREATED);
booking.setCreatedAt(LocalDateTime.now());
```
* **Pricing Rule:** Hardcoded flat `50.0` per ticket (`ticketCount * 50.0`).
* **Seat Allocation Logic:** Generates synthetic seat strings (`S1-482`, `S2-482`), not actual theater seat coordinates; within the same millisecond, every ticket shares the same `% 1000` suffix while differing by `S1`, `S2`, etc.
* **No Guest Validation:** Does not call `guest-service` to verify `guestId` exists.
* **No Input Guard:** `ticketCount` of `0` or `-1` is not rejected by DTO validation (though `show-service` would behave unexpectedly on negative counts!).

#### 4. Database Interaction
* **Database:** `ticketDb` (PostgreSQL)
* **Operations:**
  1. `INSERT INTO ticket_booking (booking_status, created_at, guest_id, schedule_id, ticket_count, total_price) VALUES (...)`
  2. `INSERT INTO ticket (booking_id, seat_number, ticket_status) VALUES (...)` (× `ticketCount`, via cascade)
  3. `INSERT INTO booking_status_history (booking_id, status, updated_at) VALUES (...)`

#### 5. Sample Request & Response
**Request (`POST http://localhost:8083/api/tickets/book`):**
```json
{
  "guestId": 1,
  "scheduleId": 1,
  "ticketCount": 2
}
```
**Success Response (`200 OK`):**
```json
{
  "bookingId": 1,
  "seatNumbers": [
    "S1-482",
    "S2-482"
  ],
  "bookingStatus": "CREATED",
  "totalPrice": 100.0
}
```
*Fields:* `bookingId` (PK from `ticket_booking`), `seatNumbers` (list of generated seat labels), `bookingStatus` (`CREATED`), `totalPrice` (`ticketCount * 50.0`).

**Fallback Response when Show Service is down (`503 Service Unavailable`):**
```json
{
  "success": false,
  "errorCode": "SERVICE_UNAVAILABLE",
  "message": "Show Service is unavailable. Please try again later."
}
```

#### 6. Exception Handling
* **Show Service Down / Timeout / `4xx`/`5xx` / Circuit Open (`503 Service Unavailable`):** `ShowServiceClientFallbackFactory` throws `ServiceUnavailableException`, caught by `GlobalExceptionHandler.handleServiceUnavailable(...)` ([GlobalExceptionHandler.java#L15-L20](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/exception/GlobalExceptionHandler.java#L15-L20)), returning `503` with `ErrorResponse`.
* **Local DB or Kafka Exception (`500 Internal Server Error`):** `GlobalExceptionHandler` has no generic `@ExceptionHandler(Exception.class)`, so Spring Boot's default error handler returns `500`—**and importantly, if `ticketDb` or Kafka throws AFTER `showServiceClient.bookSeats` succeeded, seats remain deducted in `showDb` (no compensating rollback!).**

#### 7. Technical Concepts Used
* **OpenFeign + Spring Cloud CircuitBreaker (Resilience4j):** Declarative REST client wrapped with circuit breaker (`show-service`) and time limiter (`2s`).
* **Custom `CircuitBreakerNameResolver`:** Aligns Spring Cloud's default method-level key (`ShowServiceClient#bookSeats(Long,int)`) to service-level key `"show-service"`.
* **JPA Cascading (`CascadeType.ALL`):** Persists parent `TicketBooking` and child `Ticket` list in one `save()` call.
* **Event-Driven Messaging (`KafkaTemplate`):** Decouples booking creation from downstream consumers via `"ticket-events"`.

#### Interview Questions (Book Tickets)
1. **Q:** What happens if `showServiceClient.bookSeats` succeeds, and then `ticketBookingRepository.save(booking)` fails due to a DB constraint or timeout in `ticketDb`?
   * **A:** `@Transactional` rolls back `ticketDb`, **but `showDb` already committed its seat deduction**, leaving an inconsistent state (orphaned reserved seats). Fixing this requires the **Saga pattern** (calling a compensating `release-seats` API or publishing a compensation event) or reserving via an idempotent two-phase hold.
2. **Q:** Why does `FeignResilienceConfig` override `CircuitBreakerNameResolver`?
   * **A:** By default, Spring Cloud OpenFeign names circuit breakers using `Feign.configKey(...)` (which includes the class and method signature). Returning `feignClientName` maps all methods on `ShowServiceClient` to the single `"show-service"` configuration block in `application.yml`.
3. **Q:** Why is `ShowServiceClient` NOT configured with Resilience4j `Retry`?
   * **A:** `bookSeats` is a state-mutating `POST` that decrements `availableSeats`. Retrying after a read timeout when `show-service` actually processed the first call would reserve seats twice. Only idempotent reads (`show-service-idempotent-reads`) should use retry.

---

### 2. Get Booking by ID — `GET /api/tickets/{bookingId}`

#### Overview
Fetches an existing booking and its allocated seat numbers by `bookingId`. `TicketController.getBooking` delegates to `TicketServiceImpl.getBooking`, which queries `ticketBookingRepository.findById(bookingId)`, throws `RuntimeException` if absent, and maps the entity and its `tickets` list into `TicketBookingResponse`.

#### 1. Endpoint Details
* **Method & URL:** `GET http://localhost:8083/api/tickets/{bookingId}`
* **Path Parameter:** `bookingId` (`Long`)
* **Headers / Body:** None.

#### 2. Step-by-Step Internal Execution Flow
1. `TicketController.getBooking(@PathVariable Long bookingId)` calls `ticketService.getBooking(bookingId)` ([TicketController.java#L28-L31](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/controller/TicketController.java#L28-L31)).
2. `TicketServiceImpl.getBooking` calls `ticketBookingRepository.findById(bookingId)` ([TicketServiceImpl.java#L93-L98](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/service/impl/TicketServiceImpl.java#L93-L98)).
3. Throws `RuntimeException("Booking not found with id: " + bookingId)` if not present.
4. `mapToResponse(booking)` iterates `booking.getTickets()` (triggering a lazy `SELECT` on `ticket` table because `@OneToMany` defaults to `FetchType.LAZY`, allowed by Spring Boot's default `open-in-view=true`).
5. Returns `200 OK` with `TicketBookingResponse`.

#### 3. Business Logic
Simple lookup and entity-to-DTO projection (`mapToResponse`).

#### 4. Database Interaction
* **Tables:** `ticket_booking`, `ticket` in `ticketDb`
* **Operations:**
  1. `SELECT ... FROM ticket_booking WHERE id = ?`
  2. `SELECT ... FROM ticket WHERE booking_id = ?` (lazy load when `booking.getTickets()` is accessed)

#### 5. Sample Request & Response
**Request:** `GET http://localhost:8083/api/tickets/1`

**Response (`200 OK`):**
```json
{
  "bookingId": 1,
  "seatNumbers": [
    "S1-482",
    "S2-482"
  ],
  "bookingStatus": "CREATED",
  "totalPrice": 100.0
}
```

#### 6. Exception Handling
* **Booking Not Found (`500 Internal Server Error`):** `orElseThrow(() -> new RuntimeException(...))` is NOT caught by `GlobalExceptionHandler` (which only handles `ServiceUnavailableException`), so Spring Boot returns `500` instead of `404 Not Found`.

#### 7. Technical Concepts Used
* **JPA `@OneToMany` Default `FetchType.LAZY` & `open-in-view`:** Accessing `booking.getTickets()` outside `@Transactional` succeeds only because `spring.jpa.open-in-view=true` by default; setting it `false` without `@Transactional(readOnly = true)` or `JOIN FETCH` would throw `LazyInitializationException`.

#### Interview Questions (Get Booking by ID)
1. **Q:** How many SQL queries does `GET /api/tickets/1` execute, and why?
   * **A:** Two queries: one for `ticket_booking` (`findById`) and a second lazy-load query for `ticket` when `booking.getTickets()` is accessed in `mapToResponse`. Using a JPQL `JOIN FETCH` or `@EntityGraph` reduces it to one query.
2. **Q:** What happens if you call `GET /api/tickets/999`?
   * **A:** It returns `500 Internal Server Error` instead of `404` because `TicketServiceImpl` throws a generic `RuntimeException` and `GlobalExceptionHandler` only has an `@ExceptionHandler` for `ServiceUnavailableException`.

---

### 3. Cancel Booking — `PUT /api/tickets/{bookingId}/cancel`

#### Overview
Marks an existing booking and all of its child `Ticket` records as `CANCELLED` inside a `@Transactional` boundary, and appends a `CANCELLED` record to `booking_status_history`. Notably, cancellation is purely local to `ticketDb`—it does **not** call `show-service` to release seats or `payment-service` to refund payment.

#### 1. Endpoint Details
* **Method & URL:** `PUT http://localhost:8083/api/tickets/{bookingId}/cancel`
* **Path Parameter:** `bookingId` (`Long`)
* **Headers / Body:** None.

#### 2. Step-by-Step Internal Execution Flow
1. `TicketController.cancelBooking(@PathVariable Long bookingId)` calls `ticketService.cancelBooking(bookingId)` ([TicketController.java#L33-L36](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/controller/TicketController.java#L33-L36)).
2. `@Transactional` starts a transaction on `ticketDb` ([TicketServiceImpl.java#L100-L119](file:///d:/Escape-Project/ticket-service/src/main/java/com/imagica/ticket_service/service/impl/TicketServiceImpl.java#L100-L119)).
3. Loads `TicketBooking` via `findById(bookingId)` (throws `RuntimeException` if absent).
4. Sets `booking.setBookingStatus(BookingStatus.CANCELLED)` and loops `booking.getTickets()`, setting every `ticket.setTicketStatus(TicketStatus.CANCELLED)`.
5. Calls `ticketBookingRepository.save(booking)` (cascading updates to `ticket`).
6. Creates and saves a new `BookingStatusHistory` with `status = CANCELLED` and `updatedAt = LocalDateTime.now()`.
7. Maps updated entity to `TicketBookingResponse` and returns `200 OK`.

#### 3. Business Logic
```java
booking.setBookingStatus(TicketBooking.BookingStatus.CANCELLED);
for (Ticket ticket : booking.getTickets()) {
    ticket.setTicketStatus(Ticket.TicketStatus.CANCELLED);
}
TicketBooking updatedBooking = ticketBookingRepository.save(booking);

BookingStatusHistory history = new BookingStatusHistory();
history.setBooking(updatedBooking);
history.setStatus(TicketBooking.BookingStatus.CANCELLED);
history.setUpdatedAt(LocalDateTime.now());
bookingStatusHistoryRepository.save(history);
```
* **Gaps Observed:**
  1. **No state validation / idempotency guard:** Calling `cancelBooking` twice on an already-cancelled booking executes the update again and inserts a duplicate `CANCELLED` history row.
  2. **No downstream compensation:** Neither releases reserved seats in `show-service` nor initiates a refund in `payment-service`.

#### 4. Database Interaction
* **Tables:** `ticket_booking` (`SELECT`, `UPDATE`), `ticket` (`SELECT`, `UPDATE` per ticket), `booking_status_history` (`INSERT`).

#### 5. Sample Request & Response
**Request:** `PUT http://localhost:8083/api/tickets/1/cancel`

**Response (`200 OK`):**
```json
{
  "bookingId": 1,
  "seatNumbers": [
    "S1-482",
    "S2-482"
  ],
  "bookingStatus": "CANCELLED",
  "totalPrice": 100.0
}
```

#### 6. Exception Handling
* **Booking Not Found (`500 Internal Server Error`):** Throws `RuntimeException`, not mapped in `GlobalExceptionHandler`.

#### 7. Technical Concepts Used
* **Audit History Pattern (`BookingStatusHistory`):** Appends immutable state-transition rows rather than only overwriting current status.
* **Cascading Updates (`CascadeType.ALL`):** Saving `TicketBooking` automatically persists `TicketStatus.CANCELLED` changes on child `Ticket` entities.

#### Interview Questions (Cancel Booking)
1. **Q:** Why keep a separate `booking_status_history` table if `ticket_booking` already has `booking_status`?
   * **A:** `ticket_booking.booking_status` only tracks the latest state, whereas `booking_status_history` provides an audit trail of every transition (`CREATED` → `PAYMENT_PENDING` → `CONFIRMED` / `CANCELLED`) with timestamps for debugging and customer support.
2. **Q:** What happens in the wider distributed system when a user cancels a booking via `PUT /api/tickets/1/cancel`?
   * **A:** Only `ticketDb` is updated. Seats remain reserved in `showDb` and any payment remains `SUCCESS` in `paymentDb` until a Saga / Kafka `ticket-cancelled` event is implemented.

---

### 4. Actuator Resilience & Health Endpoints — `/actuator/*`

Configured in [application.yml#L49-L59](file:///d:/Escape-Project/ticket-service/src/main/resources/application.yml#L49-L59):
```yaml
management:
  endpoints:
    web:
      exposure:
        include: health,info,circuitbreakers,circuitbreakerevents,retries,timelimiters
  endpoint:
    health:
      show-details: always
  health:
    circuitbreakers:
      enabled: true
```
* `GET /actuator/health` — Shows DB, diskSpace, ping, and `circuitBreakers` (`show-service` status turns `CIRCUIT_OPEN` / `DOWN` when open).
* `GET /actuator/circuitbreakers` — Exposes state (`CLOSED` / `OPEN` / `HALF_OPEN`), `failureRate`, `bufferedCalls`, `failedCalls`, `notPermittedCalls`.
* `GET /actuator/circuitbreakerevents` — Ring-buffer of `ERROR`, `SUCCESS`, `NOT_PERMITTED`, and `STATE_TRANSITION` events.
* `GET /actuator/retries` & `GET /actuator/timelimiters` — Exposes configured retry (`show-service-idempotent-reads`) and time limiter (`show-service`) states.

---

## Cross-Service Interaction, Resilience4j & Kafka

### 1. Resilience4j Configuration ([application.yml](file:///d:/Escape-Project/ticket-service/src/main/resources/application.yml))

| Policy | Instance Name | Exact Settings in Code | Why |
| :--- | :--- | :--- | :--- |
| **OpenFeign Timeouts** | `show-service` | `connectTimeout: 500ms`, `readTimeout: 1000ms` | Prevents socket hang if `show-service` is unreachable or slow |
| **CircuitBreaker** | `show-service` | `COUNT_BASED`, `slidingWindowSize: 10`, `minimumNumberOfCalls: 5`, `failureRateThreshold: 50%`, `waitDurationInOpenState: 10s`, `permittedNumberOfCallsInHalfOpenState: 2`, `automaticTransitionFromOpenToHalfOpenEnabled: true` | Fails fast after 5+ calls with >50% failure rate; probes recovery after 10s |
| **TimeLimiter** | `show-service` | `timeoutDuration: 2s`, `cancelRunningFuture: true` | Caps total async Resilience4j call duration at 2 seconds |
| **Retry** | `show-service-idempotent-reads` | `maxAttempts: 3`, `waitDuration: 200ms`, `exponentialBackoffMultiplier: 2`, `IOException`/`TimeoutException` | **Configured but NOT attached** to `ShowServiceClient.bookSeats` so non-idempotent seat reservations never double-book |
| **Fallback** | `ShowServiceClientFallbackFactory` | Throws `ServiceUnavailableException` → `GlobalExceptionHandler` returns `503 SERVICE_UNAVAILABLE` | Returns clean JSON instead of raw Feign/Resilience4j stack exceptions |

### 2. Kafka Producer & Topic Mismatch Across Services!
In `TicketServiceImpl.bookTickets`:
```java
kafkaTemplate.send("ticket-events", event);
```
* **What happens today:** `ticket-service` produces `TicketBookedEvent` onto topic **`"ticket-events"`** (using `JsonSerializer`).
* **Who consumes it:** `guest-service` listens on **`"ticket-events"`** (`KafkaConsumerService`).
* **Critical Integration Gap Discovered in Code:**
  * `payment-service` (`TicketBookedEventConsumer`) listens on **`"ticket-booked"`** (`app.kafka.topics.ticket-booked=ticket-booked`), NOT `"ticket-events"`! So when you call `POST /api/tickets/book`, `guest-service` receives the event, **but `payment-service` never receives it**!
  * Furthermore, `ticket-service` has **no `@KafkaListener`** for `payment-success` or `payment-failed`, so `TicketBooking.bookingStatus` never automatically advances from `CREATED` to `CONFIRMED` or `CANCELLED`.

---

## Automated Test Suite Breakdown

`ticket-service` has the strongest automated test suite of the services so far, running completely offline against **H2 in PostgreSQL mode** ([application-test.properties](file:///d:/Escape-Project/ticket-service/src/test/resources/application-test.properties)):

1. **[ShowServiceCircuitBreakerTest.java](file:///d:/Escape-Project/ticket-service/src/test/java/com/imagica/ticket_service/client/ShowServiceCircuitBreakerTest.java):**
   * Points `show.service.base-url=http://127.0.0.1:9` (closed port) with `200ms` timeouts.
   * Calls `showServiceClient.bookSeats(1L, 1)` 5 times → asserts `ServiceUnavailableException` each time, then asserts `CircuitBreaker("show-service").getState() == OPEN`, then verifies a 6th call still goes through fallback immediately.
   * Asserts `retryRegistry` has **no** `"show-service"` retry (protecting `bookSeats`), while `"show-service-idempotent-reads"` exists.
   * Calls `GET /actuator/circuitbreakers` via `MockMvc` and asserts `"show-service"` is exposed.
2. **[ShowServiceClientFallbackFactoryTest.java](file:///d:/Escape-Project/ticket-service/src/test/java/com/imagica/ticket_service/client/ShowServiceClientFallbackFactoryTest.java):**
   * Unit test verifying `ShowServiceClientFallbackFactory.create(new ConnectException(...))` throws `ServiceUnavailableException` with the exact user-friendly message.
3. **[GlobalExceptionHandlerTest.java](file:///d:/Escape-Project/ticket-service/src/test/java/com/imagica/ticket_service/exception/GlobalExceptionHandlerTest.java):**
   * Standalone `MockMvc` test verifying `ServiceUnavailableException` maps to HTTP `503` with `success=false`, `errorCode="SERVICE_UNAVAILABLE"`.
4. **[TicketServiceApplicationTests.java](file:///d:/Escape-Project/ticket-service/src/test/java/com/imagica/ticket_service/TicketServiceApplicationTests.java):**
   * Full `@SpringBootTest` context load test under `@ActiveProfiles("test")`.

---

## Implemented vs. Production-Ready Improvements

| Area | What Is Implemented Today | What Should Be Improved for Production |
| :--- | :--- | :--- |
| **Kafka Topic Alignment** | Produces to `"ticket-events"` while `payment-service` listens to `"ticket-booked"` | Align topic name (`ticket-booked`) across producer & consumers; add `@KafkaListener` in `ticket-service` for `payment-success` / `payment-failed` |
| **Transactional Outbox / Saga** | Synchronous `show-service` call + local DB save + `kafkaTemplate.send()` inside one `@Transactional` | Implement **Transactional Outbox** for Kafka publishing and a **Saga compensating action** (`release-seats`) if local DB save or payment fails |
| **Exception Handling** | Only `ServiceUnavailableException` handled (`503`); missing booking throws `RuntimeException` (`500`) | Add `BookingNotFoundException` (`404`), `InvalidBookingStateException` (`400`/`409`), and `@Valid` validation handler (`400`) |
| **Input & Guest Validation** | No `@Valid` on `TicketBookingRequest`; no check that `guestId` exists or `ticketCount > 0` | Add `@NotNull`, `@Min(1)` on `ticketCount`, and validate guest existence (via `guest-service` Feign client or cached projection) |
| **Pricing & Seat Numbers** | Hardcoded `ticketCount * 50.0` and `"S" + i + "-" + currentTimeMillis() % 1000` | Fetch show/tier price from `show-service` and allocate deterministic sequential/unique seat numbers (`UUID` or DB sequence) |
| **Response Envelope & Status** | Returns raw `TicketBookingResponse` (`200 OK`) | Standardize `ApiResponse<T>` across all services and return `201 Created` on `POST /api/tickets/book` |
| **Cancellation Lifecycle** | `cancelBooking` only updates `ticketDb` and allows repeat cancellations | Guard against already-cancelled bookings, call `release-seats` / publish `ticket-cancelled` event, and trigger refund |

---

## Overall Summary & Interview Preparation

### 1. Overall Architecture & Execution-Flow Summary
`ticket-service` is a Spring Boot (`4.0.3`, Spring Cloud `2025.1.0`, Java 21) orchestrator microservice on port `8083` owning `ticket_booking`, `ticket`, and `booking_status_history` in PostgreSQL (`ticketDb`). It demonstrates synchronous service-to-service communication via **OpenFeign** wrapped in **Resilience4j** (CircuitBreaker + TimeLimiter + FallbackFactory, intentionally omitting Retry on non-idempotent seat booking), combined with asynchronous event publishing via **Apache Kafka** (`ticket-events`) and full Actuator observability for circuit breaker internals.

### 2. Important Technical Concepts to Revise
* Resilience4j **CircuitBreaker** state machine (`CLOSED` → `OPEN` → `HALF_OPEN`), `COUNT_BASED` sliding window, and `TimeLimiter`
* Why **Retry** must NOT be blindly attached to non-idempotent `POST` operations
* Spring Cloud OpenFeign `FallbackFactory` vs. `fallback`, `CircuitBreakerNameResolver`, and `connectTimeout`/`readTimeout`
* Distributed data consistency challenges: **Dual-write problem** (DB + Kafka) and **Saga compensating transactions** (cross-service rollback)
* JPA `@OneToMany` + `CascadeType.ALL`, `FetchType.LAZY`, and `@Enumerated(EnumType.STRING)`
* Merging `application.properties` + `application.yml` in Spring Boot and isolating tests with `@ActiveProfiles("test")` + H2 PostgreSQL mode

### 3. 18 Potential Interview Questions (Based on This Implementation)

1. **Trace the complete flow of `POST /api/tickets/book` in `ticket-service`, including what happens when `show-service` is down.**
   * *Answer:* `TicketController` calls `TicketServiceImpl.bookTickets` (`@Transactional`), which calls `ShowServiceClient.bookSeats` via OpenFeign protected by Resilience4j CircuitBreaker (`show-service`) and TimeLimiter (`2s`). If `show-service` succeeds, `ticketDb` saves `TicketBooking`, child `Ticket`s (via `CascadeType.ALL`), and `BookingStatusHistory`, and `KafkaTemplate` emits `TicketBookedEvent` to `"ticket-events"`. If `show-service` fails, `ShowServiceClientFallbackFactory` throws `ServiceUnavailableException` and `GlobalExceptionHandler` returns `503 SERVICE_UNAVAILABLE` without writing to `ticketDb` or Kafka.
2. **Why did you configure a `CircuitBreakerNameResolver` bean in `FeignResilienceConfig`?**
   * *Answer:* Spring Cloud's default resolver names circuit breakers by Feign's method signature (`ShowServiceClient#bookSeats(Long,int)`), which wouldn't match `resilience4j.circuitbreaker.instances.show-service` in `application.yml`. Overriding it to return `feignClientName` groups all methods on `ShowServiceClient` under one `"show-service"` breaker.
3. **Walk through the exact numbers that cause the `show-service` circuit breaker to open.**
   * *Answer:* `slidingWindowType=COUNT_BASED`, `slidingWindowSize=10`, `minimumNumberOfCalls=5`, `failureRateThreshold=50%`. Once at least 5 calls are recorded and >50% fail (as verified in `ShowServiceCircuitBreakerTest` with 5 consecutive failures), it transitions to `OPEN` for `10s`, blocking calls immediately via fallback before allowing 2 test calls in `HALF_OPEN`.
4. **Why is `show-service-idempotent-reads` Retry defined in `application.yml` but NOT attached to `bookSeats`?**
   * *Answer:* `POST /api/schedules/{id}/book-seats` mutates seat inventory and is not idempotent. Retrying after a read timeout could deduct seats twice. Retry is reserved for future read-only `GET` Feign methods.
5. **What is the difference between OpenFeign's `readTimeout` (1000ms) and Resilience4j `TimeLimiter` (`timeoutDuration: 2s`)?**
   * *Answer:* Feign's `connectTimeout`/`readTimeout` controls the underlying HTTP client socket timeouts, whereas Resilience4j's `TimeLimiter` bounds the total execution time of the asynchronous Resilience4j wrapper (including thread scheduling/retries if enabled) and cancels the `Future` at 2 seconds.
6. **What is the advantage of `FallbackFactory<ShowServiceClient>` over a plain `fallback` class?**
   * *Answer:* `FallbackFactory` receives the `Throwable cause` that triggered the fallback, allowing you to log the root cause (`ConnectException`, `TimeoutException`, `CallNotPermittedException`, `FeignException`) or branch fallback behavior by exception type.
7. **What happens if `show-service` is UP, seats are booked (`showDb` updated), and then `ticketBookingRepository.save()` fails?**
   * *Answer:* Local `@Transactional` rolls back `ticketDb`, but `showDb` remains mutated because HTTP/REST calls cannot participate in a single local ACID transaction. You need a Saga compensating call (`release-seats`) or two-phase reservation.
8. **What is the "dual-write problem" in `TicketServiceImpl.bookTickets` with PostgreSQL and Kafka?**
   * *Answer:* Saving to `ticketDb` and calling `kafkaTemplate.send("ticket-events", event)` are two separate systems with no distributed transaction. If the app crashes after DB commit before Kafka ack (or Kafka fails asynchronously after `send()`), the event is lost. The **Transactional Outbox Pattern** (with Debezium/poller) solves this.
9. **Notice `ticket-service` uses BOTH `application.properties` and `application.yml`. How does Spring Boot handle both?**
   * *Answer:* Spring Boot loads and merges both property sources into the `Environment` (`.properties` has higher precedence than `.yml` if the exact same key appears in both).
10. **Why did `TicketServiceImpl` still work when `TicketRepository` was `@Autowired` even though it's never called directly?**
    * *Answer:* `TicketBooking.tickets` has `cascade = CascadeType.ALL`, so saving `TicketBooking` automatically cascades `PERSIST` and `MERGE` operations to every child `Ticket` in the list.
11. **What bug can `seatNumber = "S" + i + "-" + System.currentTimeMillis() % 1000` cause under load?**
    * *Answer:* Two different bookings happening 1,000ms apart (or in the same millisecond) can generate identical seat numbers (`S1-482`) for the same schedule because `% 1000` wraps every second and isn't tied to actual seat inventory or a DB sequence.
12. **Why does `GET /api/tickets/999` return `500` instead of `404` right now?**
    * *Answer:* `TicketServiceImpl.getBooking` throws `new RuntimeException("Booking not found...")`, and `GlobalExceptionHandler` only handles `ServiceUnavailableException`, so Spring Boot's default error handler turns it into `500`.
13. **What happens if `show-service` returns `500` because `"Not enough available seats"` when `ticket-service` calls `bookSeats`?**
    * *Answer:* Feign throws `FeignException.InternalServerError`, which triggers `ShowServiceClientFallbackFactory`, converts a business rule failure (`sold out`) into `503 SERVICE_UNAVAILABLE`, and counts toward opening the circuit breaker for everyone!
14. **How do `ShowServiceCircuitBreakerTest` and `TicketServiceApplicationTests` run without PostgreSQL or `show-service` running?**
    * *Answer:* `@ActiveProfiles("test")` activates `application-test.properties`, which configures an in-memory H2 database in PostgreSQL compatibility mode (`MODE=PostgreSQL`), sets `show.service.base-url=http://127.0.0.1:9` (a closed port) with `200ms` timeouts, and avoids needing Kafka because no `bookTickets` call sends to Kafka in those tests.
15. **What is the difference between `GlobalExceptionHandlerTest` (standalone `MockMvc`) and `ShowServiceCircuitBreakerTest` (`@SpringBootTest` + `@AutoConfigureMockMvc`)?**
    * *Answer:* `MockMvcBuilders.standaloneSetup` manually instantiates the controller and advice with a Mockito mock in milliseconds without starting a Spring context; `@SpringBootTest` boots the full application context, real Feign client, Resilience4j registries, H2, and Actuator endpoints.
16. **How does `BookingStatusHistory` work during `bookTickets` and `cancelBooking`?**
    * *Answer:* Each state change inserts a new row into `booking_status_history` referencing `ticket_booking.id` (`CREATED` on booking, `CANCELLED` on cancellation) with `updatedAt` timestamp.
17. **What topic mismatch exists between `ticket-service`, `guest-service`, and `payment-service` in the current codebase?**
    * *Answer:* `ticket-service` sends `TicketBookedEvent` to `"ticket-events"` and `guest-service` listens on `"ticket-events"`, whereas `payment-service` listens on `"ticket-booked"`. Additionally, `ticket-service` has no listener for `"payment-success"` or `"payment-failed"` yet.
18. **Why is `ticket-service` NOT using `ApiResponse<T>` like `guest-service`, `show-service`, and `payment-service`, and how does that affect consumers/API Gateways?**
    * *Answer:* `TicketController` returns `TicketBookingResponse` directly on success and `ErrorResponse` on `503`, whereas the other services wrap payloads in `ApiResponse<T>`. In a real API Gateway / frontend, inconsistent response envelopes force clients to write per-service response parsers.
