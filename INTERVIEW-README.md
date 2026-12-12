# Interview README — Theme Park Booking

Use this file to prepare. Every answer matches the code in this repo. If a feature is not built, the answer says so. Do not claim the API Gateway, Eureka, JWT, or Kubernetes. Those names appear in the main README and are not implemented.

## 30-second pitch

This is a Java 21 Spring Boot system with four services: Guest, Show, Ticket, and Payment. Each service has its own PostgreSQL database. Ticket Service calls Show Service with OpenFeign to reserve seats, and that call is protected by a Resilience4j circuit breaker and a time limiter. Ticket Service then publishes a Kafka event. Payment Service stores the payment, keeps a status history, and publishes success or failure. Docker Compose starts Kafka and Zookeeper only. The Spring Boot apps run with Maven.

## How a booking works today

1. Client calls `POST /api/tickets/book` on Ticket Service (port 8083).
2. Ticket Service calls Show Service (port 8082): `POST /api/schedules/{id}/book-seats`.
3. Show Service checks `availableSeats`, subtracts the count, and adds the same count to `reservedSeats`.
4. That Feign call has a circuit breaker named `show-service` and a 2 second time limiter. It is not retried.
5. If Show Service is down, the fallback throws `ServiceUnavailableException` and the client gets HTTP 503.
6. If the call succeeds, Ticket Service saves the booking and publishes `TicketBookedEvent` to the topic `ticket-events`.
7. Guest Service consumes `ticket-events` and logs the event. It does not update a balance.
8. Payment Service consumes a different topic, `ticket-booked`. A normal booking does not create a payment by itself.
9. `POST /api/payments` creates the payment. Status moves `INITIATED` → `PROCESSING` → `SUCCESS` when the amount is greater than zero. Each change is stored in `payment_status_history`. Success is published to `payment-success`. A non-positive amount is `FAILED` and is published to `payment-failed`.
10. `PUT /api/payments/{id}/refund` works only when the status is `SUCCESS`.

There is no real payment gateway. Success is decided inside `PaymentServiceImpl`.

## What is not built

Say this before the interviewer finds it.

- No API Gateway, no Eureka, no JWT, no Redis, no Zipkin.
- No saga. A failed payment does not release the seats.
- No dead-letter topic and no consumer retry handler.
- No `@Version` on seat inventory, so concurrent bookings can oversell.
- Ticket publishes `ticket-events`. Payment listens on `ticket-booked`. Those topics are not connected.
- `docker compose up` starts Kafka and Zookeeper only. PostgreSQL and the four apps are outside Compose.

---

## Architecture

### 1. Why a separate service and database per capability?

Each service owns one business capability and the tables for that capability. Guest data, seat inventory, bookings, and payments change for different reasons and can be deployed separately. A shared database would let Ticket Service query Show tables directly, which couples the services at the schema. Here the only ways to talk are HTTP and Kafka.

The cost is distributed failure. Reserving seats and saving a ticket are not one database transaction.

### 2. Why is Ticket to Show synchronous Feign, while the booking notification is Kafka?

Seat inventory must be checked before the booking is saved. If I publish "book seats" and continue, I can sell a ticket for a full show. Feign gives Ticket Service a yes or no in the same request.

Kafka is used after the booking exists. Guest Service and Payment Service can react later, and Ticket Service does not need them to be up at the moment of booking. That split is command versus notification: the seat change is a command, the booked event is a notification.

### 3. What happens if Show Service accepts the seats and Ticket Service crashes before the insert commits?

The seats are already reserved in `showDb`, and there is no booking row in `ticketDb`. There is no compensating call to release the seats. The guest sees an error and the seats stay reserved.

`@Transactional` on `bookTickets` does not cover the Feign call. The Show Service transaction commits in the other process. I would fix this with a short-lived reservation and a release event, or with a saga: on failure, Ticket Service calls a release endpoint or publishes `seat.release`.

### 4. Why does Payment listen on `ticket-booked` while Ticket publishes `ticket-events`?

This is a wiring bug, not a design. `TicketServiceImpl` sends to `ticket-events`. Payment's `application.properties` sets `app.kafka.topics.ticket-booked=ticket-booked`. Guest Service is the consumer of `ticket-events`. A booking event never reaches Payment Service. Payment is created only by `POST /api/payments`, or by a message that is actually produced to `ticket-booked`.

If asked how to fix it: publish to one agreed topic name, or publish the same event to the topic Payment already consumes. Do not pretend the flow is connected.

### 5. The README says Gateway, Eureka, and JWT. Where are they?

They are not in the repository. There is no Spring Cloud Gateway module, no Eureka server, and no security filter. Clients call each service port directly: 8081, 8082, 8083, 8084. I should not describe them as done.

---

## JPA and payments

### 6. Why is the entity never returned from the controller?

`PaymentController` returns `PaymentResponse`, built by `PaymentMapper`. The API shape stays stable if the table changes. Returning `Payment` would expose persistence fields, lazy relations, and make Jackson serialization depend on Hibernate. The same rule is used for request bodies: `PaymentRequest` is validated, then mapped inside the service.

### 7. Why `BigDecimal` for money, not `double`?

`Payment.amount` is `BigDecimal` with precision 12 and scale 2. `double` cannot represent decimal money exactly, so 0.1 + 0.2 style errors show up in totals and refunds. `TicketBookedEvent.totalAmount` is still a `Double`, and the consumer does `BigDecimal.valueOf(event.getTotalAmount())`. That is a weak spot. The event should carry a decimal string or an integer number of paise.

### 8. Why a unique constraint on `booking_id`?

One booking should have one payment. `Payment` has a unique constraint on `booking_id`, and `PaymentRepository.existsByBookingId` rejects a second create with HTTP 409 (`DuplicatePaymentException`). The constraint is the real guard. The exists-check can still race: two transactions can both see "no row" and both insert. The database then rejects one of them. The service should catch that constraint violation and return the same 409.

### 9. Why `payment_status_history` instead of only updating `payment_status`?

The payment row shows the current status. The history row shows the path: old status, new status, and `changedAt`. That is what you need for disputes, refunds, and "why did this fail". Updating one column destroys the previous status. `recordStatusChange` writes a history row on every transition, including the first one where `oldStatus` is null.

### 10. What does `@Transactional` cover in `createPayment`, and what does it not cover once you call Kafka?

`createPayment` and `processPayment` run in one transaction: the payment row and the history rows commit or roll back together. `kafkaTemplate.send` is inside that method, but the broker is not part of the database transaction. If the commit fails after the send, consumers can see a success event for a payment that was rolled back. If the commit succeeds and the process dies before the send, the payment is `SUCCESS` and no event goes out.

The usual fix is the transactional outbox: write the event in the same database transaction, and a separate publisher reads that table and sends to Kafka.

### 11. Can two requests create two payments for one booking?

The application check is not enough under concurrency. The unique constraint on `booking_id` is what stops two rows. One request gets the row. The other should fail on insert. Today that failure can surface as a 500 unless it is mapped to `DuplicatePaymentException`. For the Kafka path, `processTicketBookedEvent` returns early when the booking already has a payment, so a redelivered event does not charge again after the first row exists.

### 12. Why can you refund only from `SUCCESS`?

`refundPayment` loads the payment and allows the change only when the status is `SUCCESS`. `INITIATED`, `PROCESSING`, and `FAILED` have no captured money to return. `REFUNDED` must not be refunded again. That is a state machine, even though it is an `if` rather than a transition table. A real gateway refund would happen before the status is set to `REFUNDED`, and a failed gateway call would leave the status at `SUCCESS`.

### 13. How would a real gateway and an idempotency key change this?

Today any amount greater than zero becomes `SUCCESS` inside `processPayment`. A real design would call a gateway and wait for its result or a webhook.

The client sends an `Idempotency-Key` header. The service stores that key with a unique constraint. The first request charges and saves the response. A retry with the same key returns the saved response and does not charge again. The key is not the same thing as `booking_id`: one booking might be retried, and a new attempt after a failure might use a new key. Webhooks must also be idempotent, because gateways deliver them more than once.

---

## Kafka

### 14. What is a consumer group, and what is `payment-service-group` doing?

Consumers with the same `group.id` share the partitions of a topic. Each message is delivered to one consumer in the group. `payment-service-group` is Payment Service's group, so a second instance of Payment Service would split the partitions instead of processing every event twice. Guest Service uses `guest-service-group`, so it gets its own copy of the events it subscribes to. Different groups each receive the full stream.

### 15. Why `auto-offset-reset=earliest`?

This applies only when the group has no committed offset yet. `earliest` reads from the start of the topic, so a new consumer does not miss events that were produced before it started. `latest` would skip that backlog. After the group has committed offsets, this setting does nothing. On a long-lived topic, `earliest` can replay a large backlog on the first start.

### 16. Why `acks=all` and an idempotent producer?

`acks=all` waits until the leader and the in-sync replicas have the record. With a single broker, as in this Compose file, that still means the leader has it. The idempotent producer (`enable.idempotence=true`) attaches a producer id and sequence number so a retried send is not appended twice. Payment Service sets `acks=all`, `retries=3`, and idempotence. Ticket Service sets the JSON serializer and does not set those producer guarantees.

### 17. What if the consumer saves the payment and then crashes before the offset commit?

The default container commits the offset after the listener returns. If the process dies after the database commit and before the offset commit, Kafka delivers the same record again. `processTicketBookedEvent` checks `existsByBookingId` and returns without creating a second payment. That is the idempotency check. It depends on the unique booking id being present on the event.

### 18. Why is `trusted.packages=*` risky, and what did you set?

`JsonDeserializer` can instantiate whatever type is named in the message headers. `trusted.packages=*` allows any class on the classpath, which is unsafe if the broker is shared. Payment Service sets `trusted.packages` to `com.imagica.paymentservice.dto.event`, turns type headers off, and sets a default type of `TicketBookedEvent`. Guest Service still uses `trusted.packages=*`. I would tighten that the same way.

### 19. How would you add retry and a dead-letter topic?

This code does not have `DefaultErrorHandler` or `DeadLetterPublishingRecoverer`. If the listener throws, the container's error handler decides. The design I would add: retry with backoff for transient errors, then publish the record to `ticket-booked.DLT` with the original headers. Poison messages then stop blocking the partition. Idempotency still matters, because retries run the listener more than once.

### 20. How do you make the consumer idempotent if the same event is delivered twice?

Payment Service treats `bookingId` as the idempotency key: if a payment exists, the event is ignored. A stronger version stores the event id in a `processed_events` table with a unique constraint, in the same transaction as the payment insert. A duplicate event id then rolls back. Booking id is enough only while one booking maps to one payment. It is the wrong key if a booking can be paid, fail, and be paid again.

---

## Resilience4j

### 21. Why one circuit breaker named `show-service` instead of one per method?

The failure we care about is "Show Service is down", not "this one method is down". The default Feign name is the method signature, which would not match the `show-service` instance in `application.yml`. `FeignResilienceConfig` maps every method on that client to the client name. One open circuit then stops all calls to Show Service. There is only one method today, `bookSeats`.

### 22. What do the circuit breaker numbers mean?

From `ticket-service/src/main/resources/application.yml`:

- Count-based window of 10 calls.
- At least 5 calls before the failure rate is evaluated.
- Open when more than 50 percent of those calls fail.
- Stay open for 10 seconds.
- Then allow 2 trial calls in half-open.

Five connection failures are a 100 percent failure rate, so the circuit opens. The test calls a closed port five times and asserts state `OPEN`. The sixth call does not open a socket. Resilience4j throws `CallNotPermittedException`, and the fallback still turns that into `ServiceUnavailableException`.

### 23. Why is there no retry on `bookSeats`?

`bookSeats` is a POST that decrements seats. A retry after a timeout can reserve the seats twice: the first request succeeded and the response was lost. Retry is configured as `show-service-idempotent-reads` (3 attempts, exponential backoff) and is not attached to this client. I would use it only for a GET, such as reading availability.

### 24. What is the difference between an open circuit and a time limiter timeout?

The time limiter bounds one call. Show Service must respond within 2 seconds, or that call fails. Feign's own connect timeout is 500 ms and read timeout is 1000 ms, so those usually fire first.

The circuit breaker looks at recent outcomes. After enough failures it stops calling Show Service for 10 seconds. An open circuit fails in memory. A timeout means the call was attempted and the dependency was slow or stuck.

### 25. What does the fallback return, and which HTTP status?

`ShowServiceClientFallbackFactory` does not return an empty booking. It throws `ServiceUnavailableException` with the message "Show Service is unavailable. Please try again later." `GlobalExceptionHandler` maps that to HTTP 503 and this body:

```json
{
  "success": false,
  "errorCode": "SERVICE_UNAVAILABLE",
  "message": "Show Service is unavailable. Please try again later."
}
```

A fake successful booking in the fallback would sell tickets without seats.

### 26. Where do you look to prove the circuit is open?

`GET http://localhost:8083/actuator/circuitbreakers` shows the `show-service` state. Health also includes the circuit breaker because `registerHealthIndicator` is true. The automated proof is `ShowServiceCircuitBreakerTest`, which uses H2 and points the client at `127.0.0.1:9`.

---

## Concurrency

### 27. Two hundred people book a show with 50 seats. Can you oversell?

Yes. `bookSeats` reads `availableSeats`, checks it in Java, then writes `availableSeats - ticketCount`. Two transactions can both read 50, both pass the check, and both write 49. `SeatInventory` has no `@Version` and the update is not a conditional `UPDATE ... WHERE available_seats >= ?`. The default isolation level does not stop that lost update. Two hundred concurrent requests against 50 seats can reserve more than 50.

### 28. Optimistic locking versus a Redis decrement?

Optimistic locking: add `@Version` on `SeatInventory`. The second writer gets `OptimisticLockException` and retries the read. It is simple, stays in PostgreSQL, and fits a moderate booking rate. Under heavy contention most retries fail and latency climbs.

Redis `DECR` or a Lua script: the decrement is atomic and very fast, and you reject the request when the counter hits zero. It is a second source of truth. If Redis and PostgreSQL disagree after a crash, you must reconcile. I would use the database version first, and Redis only if the contention numbers justified it. Neither is implemented.

### 29. What do you do when `OptimisticLockException` fires?

There is no `@Version` yet, so this exception is not thrown. The pattern I would add: catch it, retry a small fixed number of times (for example 3) by re-reading the row, and if the seats are gone return a clear 409 to the client. An unbounded retry livelocks when the show is full. The loser must see "not enough seats", not a 500.

---

## Testing and operations

### 30. How did you test the circuit without starting Show Service?

`ShowServiceCircuitBreakerTest` starts Ticket Service on the `test` profile. The profile points `show.service.base-url` at `http://127.0.0.1:9`, a closed port. Five `bookSeats` calls fail with connection refused, the fallback throws `ServiceUnavailableException`, and the registry reports `OPEN`. A sixth call fails with `CallNotPermittedException` inside the fallback, still as `ServiceUnavailableException`. `GlobalExceptionHandlerTest` checks the 503 JSON without starting Show Service.

### 31. Why do tests use H2 while production uses PostgreSQL?

Ticket Service tests need a database and CI may not have PostgreSQL. `application-test.properties` uses an in-memory H2 database so `contextLoads` and the circuit test can run. H2 does not prove PostgreSQL-specific behavior: partial indexes, some lock modes, JSON types, or the exact unique-constraint error type. A Testcontainers PostgreSQL test would close that gap for the booking and payment repositories.

### 32. What does `docker compose up` start?

`docker-compose.yml` starts Zookeeper on 2181 and Kafka on 9092. It does not start PostgreSQL, Redis, Zipkin, or any Spring Boot service. Postgres is expected on `localhost:5000` with databases `guestDb`, `showDb`, `ticketDb`, and `paymentDb`. Each service is started with `mvnw spring-boot:run`.

### 33. How would you trace one booking across services?

There is no tracing library and no Zipkin in Compose. Logs are per service and are not tied together by a trace id. I would add Micrometer Tracing on the gateway and each service, propagate W3C `traceparent` on Feign, and use Kafka record headers for the same trace id. One booking would then be one trace: gateway, Ticket, Show, Kafka, Payment.

---

## The flaw to volunteer

Seats are decremented in Show Service before the ticket row commits, and nothing releases them if the ticket save fails. The circuit breaker stops Ticket Service from waiting on a dead Show Service. It does not make the booking atomic.

## Payment Service startup failure

If startup fails with `OpenAiAudioSpeechModel` and "At least one credential source must be specified", Spring AI is on the classpath. This service does not call OpenAI. `pom.xml` has no Spring AI dependency. From `payment-service` run:

```powershell
.\mvnw.cmd dependency:tree -Dincludes=org.springframework.ai
.\mvnw.cmd clean spring-boot:run
```

If the tree still shows `spring-ai`, remove that dependency. If the tree is empty and the IDE still fails, the IDE is running a stale classpath. Reimport Maven and run the `payment-service` module. The database name in `application.properties` is `paymentDb`.
