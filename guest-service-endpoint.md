# Guest Service — Endpoint & Architecture Reference

> **Service:** `guest-service` · **Port:** `8081` · **Base Path:** `/api/guests` · **Database:** `guestDb` (PostgreSQL) · **Kafka:** Consumer (`ticket-events`)

---

## Table of Contents

1. [Service Snapshot & Core Components](#service-snapshot--core-components)
2. [Endpoints Quick Reference](#endpoints-quick-reference)
3. [Endpoint-by-Endpoint Deep Dive](#endpoint-by-endpoint-deep-dive)
   - [1. Create Guest — `POST /api/guests`](#1-create-guest--post-apiguests)
   - [2. Get Guest by ID — `GET /api/guests/{id}`](#2-get-guest-by-id--get-apiguestsid)
   - [3. Update Guest — `PUT /api/guests/{id}`](#3-update-guest--put-apiguestsid)
   - [4. Get Guest by Email — `GET /api/guests/email/{email}`](#4-get-guest-by-email--get-apiguestsemailemail)
4. [Supporting Internal Components & Async Messaging](#supporting-internal-components--async-messaging)
5. [Implemented vs. Production-Ready Improvements](#implemented-vs-production-ready-improvements)
6. [Overall Summary & Interview Preparation](#overall-summary--interview-preparation)
   - [Architecture & Execution-Flow Summary](#1-overall-architecture--execution-flow-summary)
   - [Technical Concepts to Revise](#2-important-technical-concepts-to-revise)
   - [18 Potential Interview Questions](#3-18-potential-interview-questions-based-on-this-implementation)

---

## Service Snapshot & Core Components

| Component | File / Location | Role |
| :--- | :--- | :--- |
| **Entry Point** | [GuestServiceApplication.java](file:///d:/Escape-Project/guest-service/src/main/java/com/imagica/guest_service/GuestServiceApplication.java) | Bootstraps Spring Boot (`@SpringBootApplication`) |
| **Configuration** | [application.properties](file:///d:/Escape-Project/guest-service/src/main/resources/application.properties) | Port `8081`, PostgreSQL `localhost:5000/guestDb`, `ddl-auto=update`, Swagger UI, Kafka consumer `guest-service-group` |
| **OpenAPI / Swagger** | [SwaggerConfig.java](file:///d:/Escape-Project/guest-service/src/main/java/com/imagica/guest_service/config/SwaggerConfig.java) | Exposes `/swagger-ui/index.html` and `/v3/api-docs` |
| **Controller** | [GuestController.java](file:///d:/Escape-Project/guest-service/src/main/java/com/imagica/guest_service/controller/GuestController.java) | REST controller (`@RequestMapping("api/guests")`) with 4 endpoints |
| **Service Layer** | [GuestService.java](file:///d:/Escape-Project/guest-service/src/main/java/com/imagica/guest_service/service/GuestService.java) | Guest CRUD business logic and `@Transactional` boundaries |
| **Kafka Consumer** | [KafkaConsumerService.java](file:///d:/Escape-Project/guest-service/src/main/java/com/imagica/guest_service/service/KafkaConsumerService.java) | Listens to `ticket-events` (`@KafkaListener`) |
| **Repository** | [GuestRepository.java](file:///d:/Escape-Project/guest-service/src/main/java/com/imagica/guest_service/repository/GuestRepository.java) | `JpaRepository<Guest, Long>` with `findByEmail` and `findByPhone` |
| **Entity & Enum** | [Guest.java](file:///d:/Escape-Project/guest-service/src/main/java/com/imagica/guest_service/entity/Guest.java), [roleEnum.java](file:///d:/Escape-Project/guest-service/src/main/java/com/imagica/guest_service/entity/roleEnum.java) | Maps `guest` table (`CUSTOMER`, `ADMIN`) |
| **DTOs & Mapper** | [GuestRequestDTO.java](file:///d:/Escape-Project/guest-service/src/main/java/com/imagica/guest_service/dto/GuestRequestDTO.java), [GuestResponseDTO.java](file:///d:/Escape-Project/guest-service/src/main/java/com/imagica/guest_service/dto/GuestResponseDTO.java), [ApiResponse.java](file:///d:/Escape-Project/guest-service/src/main/java/com/imagica/guest_service/dto/ApiResponse.java), [TicketBookedEvent.java](file:///d:/Escape-Project/guest-service/src/main/java/com/imagica/guest_service/dto/TicketBookedEvent.java), [GuestMapper.java](file:///d:/Escape-Project/guest-service/src/main/java/com/imagica/guest_service/mapper/GuestMapper.java) | Request validation, response envelope, event DTO, and static entity/DTO mapping |
| **Exception Handler** | [GlobalExceptionHandler.java](file:///d:/Escape-Project/guest-service/src/main/java/com/imagica/guest_service/exception/GlobalExceptionHandler.java) | `@ControllerAdvice` extending `ResponseEntityExceptionHandler` |
| **Tests** | [GuestControllerTest.java](file:///d:/Escape-Project/guest-service/src/test/java/com/imagica/guest_service/controller/GuestControllerTest.java), [GuestServiceApplicationTests.java](file:///d:/Escape-Project/guest-service/src/test/java/com/imagica/guest_service/GuestServiceApplicationTests.java) | `@WebMvcTest` controller slice tests + Spring context load test |

---

## Endpoints Quick Reference

| Method | Path | Purpose | Success Status | Handler Method |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/guests` | Register a new guest | `201 Created` | `GuestController.createGuest` |
| `GET` | `/api/guests/{id}` | Fetch guest by primary key ID | `200 OK` / `404` | `GuestController.getGuest` |
| `PUT` | `/api/guests/{id}` | Update guest profile details | `200 OK` / `404` | `GuestController.updateGuest` |
| `GET` | `/api/guests/email/{email}` | Fetch guest by unique email | `200 OK` / `404` | `GuestController.getGuestByEmail` |

---

## Endpoint-by-Endpoint Deep Dive

### 1. Create Guest — `POST /api/guests`

#### Overview
This endpoint registers a new theme park guest in the system. Before any service logic runs, Spring MVC uses Jakarta Bean Validation to enforce strict field rules on `GuestRequestDTO` (email syntax, 10–15 digit phone number, and a strong password regex). Once validated, the request passes from `GuestController` to `GuestService`, where `GuestMapper` transforms the DTO into a JPA `Guest` entity, timestamps are populated, and Hibernate inserts the row into PostgreSQL (`guestDb`). Finally, the saved entity is converted into `GuestResponseDTO` (intentionally omitting the password) and wrapped inside `ApiResponse<GuestResponseDTO>` with HTTP `201 Created`.

#### 1. Endpoint Details
* **Method & URL:** `POST http://localhost:8081/api/guests`
* **Purpose:** Create and persist a new guest record.
* **Path / Query Parameters:** None
* **Headers:** `Content-Type: application/json`
* **Request Body (`GuestRequestDTO`):**
  * `firstName` (`String`, `@NotBlank`, `@Size(max = 50)`)
  * `lastName` (`String`, `@NotBlank`, `@Size(max = 50)`)
  * `email` (`String`, `@NotBlank`, `@Email`, `@Size(max = 100)`)
  * `phone` (`String`, `@NotBlank`, `@Pattern(regexp = "^\\d{10,15}$")`)
  * `password` (`String`, `@NotBlank`, `@Size(min = 8, max = 64)`, `@Pattern` requiring >=1 lowercase, >=1 uppercase, >=2 digits, >=1 special char, and no whitespace)

#### 2. Step-by-Step Internal Execution Flow
1. **HTTP Dispatch & JSON Deserialization:** Spring's `DispatcherServlet` routes `POST /api/guests` to `GuestController.createGuest(...)`. Jackson deserializes the JSON body into a `GuestRequestDTO`.
2. **Bean Validation (`@Valid`):** Spring's `RequestResponseBodyMethodProcessor` runs Hibernate Validator against `GuestRequestDTO` ([GuestController.java#L44-L45](file:///d:/Escape-Project/guest-service/src/main/java/com/imagica/guest_service/controller/GuestController.java#L44-L45)). Any violation throws `MethodArgumentNotValidException` before the controller method body executes.
3. **Controller Delegation:** `GuestController` logs the email and calls `guestService.createGuest(request)`.
4. **Transactional Boundary:** Spring AOP intercepts `GuestService.createGuest()` because of `@Transactional` ([GuestService.java#L34-L43](file:///d:/Escape-Project/guest-service/src/main/java/com/imagica/guest_service/service/GuestService.java#L34-L43)) and opens a database transaction.
5. **DTO → Entity Mapping & Defaults:** `GuestMapper.toEntity(request)` copies `firstName`, `lastName`, `email`, `phone`, and `password` onto a new `Guest` instance (`userRole` defaults to `roleEnum.CUSTOMER`). `GuestService` sets `createdAt` and `updatedAt` to `LocalDateTime.now()`.
6. **Database Insert & Entity Validation:** `guestRepository.save(guest)` calls `SimpleJpaRepository.save()`. Because `id` is `null`, JPA calls `EntityManager.persist(guest)`. Hibernate also re-checks entity-level Bean Validation (`@Size` and `@Pattern` on `Guest.password`), then issues an `INSERT` using PostgreSQL `IDENTITY` generation to obtain the generated `id`.
7. **Entity → DTO Mapping & Response:** `GuestMapper.toResponseDTO(saved)` maps `id` → `guestId`, formats timestamps with `yyyy-MM-dd HH:mm:ss`, and excludes `password`. The controller returns `ResponseEntity.status(CREATED).body(new ApiResponse<>(true, "Guest created successfully", response))`.

#### 3. Business Logic
```java
Guest guest = GuestMapper.toEntity(request);
guest.setCreatedAt(LocalDateTime.now());
guest.setUpdatedAt(LocalDateTime.now());
Guest saved = guestRepository.save(guest);
return GuestMapper.toResponseDTO(saved);
```
* **Transformations:** `LocalDateTime` timestamps are formatted into `String` (`"yyyy-MM-dd HH:mm:ss"`) in `GuestMapper`; `Guest.id` is renamed to `GuestResponseDTO.guestId`.
* **Defaulting:** `Guest.userRole` is initialized inline to `roleEnum.CUSTOMER`.
* **Validation Gap:** There is **no pre-check** using `guestRepository.findByEmail()` or `findByPhone()` before `save()`, nor any password hashing (`BCrypt`).

#### 4. Database Interaction
* **Database / Table:** `guestDb` → `guest`
* **Operation:** `INSERT INTO guest (created_at, email, first_name, last_name, password, phone, updated_at, user_role) VALUES (...)`
* **Constraints:** Primary key `id` (`GenerationType.IDENTITY`), `NOT NULL` on `first_name`, `last_name`, `email`, `phone`, `created_at`, and unique constraints on `email` and `phone`.

#### 5. Sample Request & Response
**Request:**
```json
{
  "firstName": "John",
  "lastName": "Doe",
  "email": "john.doe@example.com",
  "phone": "1234567890",
  "password": "Password12!"
}
```
**Response (`201 Created`):**
```json
{
  "success": true,
  "message": "Guest created successfully",
  "data": {
    "guestId": 1,
    "firstName": "John",
    "lastName": "Doe",
    "email": "john.doe@example.com",
    "phone": "1234567890",
    "userRole": "CUSTOMER",
    "createdAt": "2026-12-17 12:05:10",
    "updatedAt": "2026-12-17 12:05:10"
  }
}
```
*Fields:* `success` (operation flag), `message` (human-readable status), `data` (`GuestResponseDTO` containing generated `guestId`, profile fields, `userRole`, and formatted timestamps).

#### 6. Exception Handling
* **Invalid Input (`400 Bad Request`):** `MethodArgumentNotValidException` is caught by `GlobalExceptionHandler.handleMethodArgumentNotValid(...)`, which builds a `Map<String, String>` of `field -> errorMessage` and returns `ApiResponse(false, "Validation failed", errors)`.
* **Duplicate Email or Phone (`500 Internal Server Error` in current code):** PostgreSQL throws a unique-constraint violation wrapped by Spring into `DataIntegrityViolationException`. Because `GlobalExceptionHandler` has no specific handler for `DataIntegrityViolationException`, it falls into `@ExceptionHandler(Exception.class)` and returns **`500 Internal Server Error`** with `ex.getMessage()`.
* **Malformed JSON (`400 Bad Request`):** Handled by `ResponseEntityExceptionHandler` base class (`handleHttpMessageNotReadable`).

#### 7. Technical Concepts Used
* **Jakarta Bean Validation (`@Valid`, `@NotBlank`, `@Pattern`, `@Email`):** Declarative request validation before business logic runs.
* **Spring Data JPA `save()` & `GenerationType.IDENTITY`:** `persist()` triggers immediate `INSERT` on `IDENTITY` columns (unlike `SEQUENCE`, which can batch inserts) because Hibernate needs the primary key immediately for the persistence context.
* **`@Transactional` Proxy:** Ensures atomicity and rolls back on unchecked exceptions.
* **DTO + Mapper Pattern:** Separates external API contract (`GuestRequestDTO`/`GuestResponseDTO`) from DB schema (`Guest`) and prevents leaking `password` in API responses.

#### Interview Questions (Create Guest)
1. **Q:** Why does `GuestResponseDTO` exist instead of returning the `Guest` entity directly?
   * **A:** Returning the entity would expose the `password` field, tightly couple the API contract to database column structure, and allow Jackson serialization issues if lazy relationships are added later.
2. **Q:** What happens in this codebase if two guests register with the same email?
   * **A:** `GuestService.createGuest` doesn't check `findByEmail` first, so PostgreSQL throws a unique constraint error (`DataIntegrityViolationException`). `GlobalExceptionHandler` catches it in `@ExceptionHandler(Exception.class)` and returns `500` instead of `409 Conflict`.
3. **Q:** Why did the author store `userRole` without `@Enumerated(EnumType.STRING)`? What is the risk?
   * **A:** By default, JPA uses `EnumType.ORDINAL`, storing `0` for `CUSTOMER` and `1` for `ADMIN`. If someone reorders or inserts an enum value before `ADMIN`, existing rows in PostgreSQL silently map to the wrong role.

---

### 2. Get Guest by ID — `GET /api/guests/{id}`

#### Overview
This read endpoint retrieves a single guest profile using its numeric primary key. `GuestController` extracts `{id}` from the URL path and delegates to `GuestService.getGuest(id)`, which returns an `Optional<GuestResponseDTO>`. Rather than throwing a custom `ResourceNotFoundException`, the controller explicitly branches on `Optional.isPresent()` to return either `200 OK` with the guest payload or `404 Not Found` with `data: null`.

#### 1. Endpoint Details
* **Method & URL:** `GET http://localhost:8081/api/guests/{id}`
* **Purpose:** Fetch a single guest by database primary key.
* **Path Parameter:** `id` (`Long`) — required.
* **Headers / Body:** None.

#### 2. Step-by-Step Internal Execution Flow
1. `GuestController.getGuest(@PathVariable Long id)` binds `{id}` from the URL path ([GuestController.java#L57-L68](file:///d:/Escape-Project/guest-service/src/main/java/com/imagica/guest_service/controller/GuestController.java#L57-L68)).
2. Logs `id` and calls `guestService.getGuest(id)`.
3. `GuestService.getGuest(id)` calls `guestRepository.findById(id)` and chains `.map(GuestMapper::toResponseDTO)`.
4. `JpaRepository.findById(id)` runs `SELECT ... FROM guest WHERE id = ?` in PostgreSQL (`guestDb`).
5. If found, `GuestMapper.toResponseDTO` converts the entity to `GuestResponseDTO`, and the controller returns `200 OK` with `ApiResponse(true, "Guest fetched successfully", dto)`.
6. If `Optional.empty()`, the controller returns `404 Not Found` with `ApiResponse(false, "Guest not found", null)`.

#### 3. Business Logic
```java
public Optional<GuestResponseDTO> getGuest(Long id) {
    logger.info("Fetching guest with id: {}", id);
    return guestRepository.findById(id).map(GuestMapper::toResponseDTO);
}
```
No transformations or calculations beyond mapping `Guest` → `GuestResponseDTO` when present.

#### 4. Database Interaction
* **Table:** `guest` in `guestDb`
* **Operation:** `SELECT` by primary key `id`.

#### 5. Sample Request & Response
**Request:** `GET http://localhost:8081/api/guests/1`

**Response (`200 OK`):**
```json
{
  "success": true,
  "message": "Guest fetched successfully",
  "data": {
    "guestId": 1,
    "firstName": "John",
    "lastName": "Doe",
    "email": "john.doe@example.com",
    "phone": "1234567890",
    "userRole": "CUSTOMER",
    "createdAt": "2026-12-17 12:05:10",
    "updatedAt": "2026-12-17 12:05:10"
  }
}
```
**Response when missing (`404 Not Found`):**
```json
{
  "success": false,
  "message": "Guest not found",
  "data": null
}
```

#### 6. Exception Handling
* **Missing ID:** Handled via `Optional` check returning `404 Not Found` (not an exception).
* **Non-numeric `{id}` (e.g., `/api/guests/abc`):** Spring throws `MethodArgumentTypeMismatchException`, caught by `GlobalExceptionHandler.handleAllExceptions(Exception ex)` → **`500 Internal Server Error`** (because `ResponseEntityExceptionHandler` does not override `handleTypeMismatch` and `@ExceptionHandler(Exception.class)` catches it).

#### 7. Technical Concepts Used
* **`@PathVariable` Type Conversion:** Spring's `ConversionService` converts string path segments to `Long`.
* **`Optional.map(...)` Functional Pipeline:** Avoids null checks in the service layer and keeps mapping concise.
* **Implemented vs. Production:** In production, read methods are typically annotated with `@Transactional(readOnly = true)` (skips Hibernate dirty checking) and missing resources usually throw a domain exception like `GuestNotFoundException` mapped in `@ControllerAdvice` so controllers stay thin.

#### Interview Questions (Get Guest by ID)
1. **Q:** Why use `@Transactional(readOnly = true)` on read-only service methods like `getGuest`?
   * **A:** It hints to Hibernate to skip snapshot creation and dirty checking (`FlushMode.MANUAL`), saving memory and CPU, and allows connection pools/DB routers to route reads to read replicas.
2. **Q:** What happens if someone calls `GET /api/guests/abc` in this service?
   * **A:** `MethodArgumentTypeMismatchException` is thrown during path binding, and since `GlobalExceptionHandler` has `@ExceptionHandler(Exception.class)` without a specific `TypeMismatch` handler, it returns `500` instead of `400 Bad Request`.

---

### 3. Update Guest — `PUT /api/guests/{id}`

#### Overview
This endpoint updates an existing guest's profile fields using full replacement validation (`@Valid GuestRequestDTO`). It retrieves the entity from `guestDb`, mutates `firstName`, `lastName`, `email`, `phone`, and `updatedAt` in place, and persists the changes within a `@Transactional` boundary. Notably, while `GuestRequestDTO` forces the client to supply a valid `password`, `GuestService.updateGuest` **does not update `guest.password`** in the database.

#### 1. Endpoint Details
* **Method & URL:** `PUT http://localhost:8081/api/guests/{id}`
* **Purpose:** Update an existing guest's profile details.
* **Path Parameter:** `id` (`Long`)
* **Headers:** `Content-Type: application/json`
* **Request Body:** Same `GuestRequestDTO` as `POST /api/guests` (`firstName`, `lastName`, `email`, `phone`, `password` — all `@NotBlank` and validated).

#### 2. Step-by-Step Internal Execution Flow
1. Spring validates `@PathVariable Long id` and `@Valid @RequestBody GuestRequestDTO request`.
2. `GuestController.updateGuest` calls `guestService.updateGuest(id, request)`.
3. Inside `@Transactional`, `GuestService` executes `guestRepository.findById(id)` ([GuestService.java#L59-L75](file:///d:/Escape-Project/guest-service/src/main/java/com/imagica/guest_service/service/GuestService.java#L59-L75)).
4. If empty, logs a warning and returns `Optional.empty()` → controller responds `404 Not Found`.
5. If present, `GuestService` updates `firstName`, `lastName`, `email`, `phone`, and sets `updatedAt = LocalDateTime.now()` (leaving `id`, `password`, `userRole`, and `createdAt` unchanged).
6. Calls `guestRepository.save(guest)` (which triggers Hibernate `merge`/dirty-check flush) and maps the updated entity via `GuestMapper.toResponseDTO(guest)`.
7. Controller returns `200 OK` with `ApiResponse(true, "Guest updated successfully", dto)`.

#### 3. Business Logic
```java
Optional<Guest> guestOpt = guestRepository.findById(id);
if (guestOpt.isPresent()) {
    Guest guest = guestOpt.get();
    guest.setFirstName(request.getFirstName());
    guest.setLastName(request.getLastName());
    guest.setEmail(request.getEmail());
    guest.setPhone(request.getPhone());
    guest.setUpdatedAt(LocalDateTime.now());
    guestRepository.save(guest);
    return Optional.of(GuestMapper.toResponseDTO(guest));
}
return Optional.empty();
```
* **Important Code Observation:** Even though `GuestRequestDTO` requires `password`, `updateGuest` intentionally or accidentally **ignores `request.getPassword()`**. Also, calling `guestRepository.save(guest)` inside `@Transactional` on an already-managed entity is redundant because Hibernate's dirty checking would automatically `UPDATE` on commit.

#### 4. Database Interaction
* **Table:** `guest` in `guestDb`
* **Operations:**
  1. `SELECT ... FROM guest WHERE id = ?`
  2. `UPDATE guest SET email=?, first_name=?, last_name=?, phone=?, updated_at=? WHERE id=?` (if found)

#### 5. Sample Request & Response
**Request (`PUT http://localhost:8081/api/guests/1`):**
```json
{
  "firstName": "John",
  "lastName": "Smith",
  "email": "john.smith@example.com",
  "phone": "9876543210",
  "password": "NewPassword12!"
}
```
**Response (`200 OK`):**
```json
{
  "success": true,
  "message": "Guest updated successfully",
  "data": {
    "guestId": 1,
    "firstName": "John",
    "lastName": "Smith",
    "email": "john.smith@example.com",
    "phone": "9876543210",
    "userRole": "CUSTOMER",
    "createdAt": "2026-12-17 12:05:10",
    "updatedAt": "2026-12-17 12:12:45"
  }
}
```

#### 6. Exception Handling
* **Validation Failure (`400 Bad Request`):** Handled by `GlobalExceptionHandler.handleMethodArgumentNotValid`.
* **Guest Not Found (`404 Not Found`):** Returns `ApiResponse(false, "Guest not found", null)`.
* **Duplicate Email/Phone (`500 Internal Server Error`):** Updating email/phone to one belonging to another guest violates the DB unique constraint and hits `handleAllExceptions`.

#### 7. Technical Concepts Used
* **Hibernate Dirty Checking & Managed Entity Lifecycle:** Inside a `@Transactional` persistence context, modifying setters on a fetched entity marks it dirty; Hibernate flushes the `UPDATE` SQL at commit.
* **PUT vs. PATCH Semantics:** Uses `PUT` with full `GuestRequestDTO` validation, though in practice it acts like a partial profile update (skipping `password` and `userRole`).

#### Interview Questions (Update Guest)
1. **Q:** Is `guestRepository.save(guest)` strictly required in `updateGuest`? Why or why not?
   * **A:** No. Because `updateGuest` is `@Transactional` and `guest` was loaded via `findById` in the same persistence context, it is in the **managed** state. Hibernate's dirty checking detects changes at transaction commit and executes the `UPDATE` automatically.
2. **Q:** What design flaw exists in `PUT /api/guests/{id}` reusing `GuestRequestDTO`?
   * **A:** It forces clients to send a valid `password` on every profile update even though `updateGuest` never saves `password`. Separating `GuestUpdateDTO` (without password) and having a dedicated password-change endpoint is cleaner.

---

### 4. Get Guest by Email — `GET /api/guests/email/{email}`

#### Overview
This lookup endpoint finds a guest profile by unique email address. Unlike `getGuest` (which uses an `if/else` block), `getGuestByEmail` uses a functional `Optional.map(...).orElse(...)` chain in the controller ([GuestController.java#L90-L97](file:///d:/Escape-Project/guest-service/src/main/java/com/imagica/guest_service/controller/GuestController.java#L90-L97)) to delegate to `GuestService.getGuestByEmail(email)` and `GuestRepository.findByEmail(email)`.

#### 1. Endpoint Details
* **Method & URL:** `GET http://localhost:8081/api/guests/email/{email}`
* **Purpose:** Retrieve guest profile by email address.
* **Path Parameter:** `email` (`String`)
* **Headers / Body:** None.

#### 2. Step-by-Step Internal Execution Flow
1. `GuestController.getGuestByEmail(@PathVariable String email)` receives `{email}`.
2. Calls `guestService.getGuestByEmail(email)`.
3. `GuestService` delegates to `guestRepository.findByEmail(email)` and maps the `Optional<Guest>` via `GuestMapper::toResponseDTO`.
4. Spring Data JPA derives the SQL query from the method name `findByEmail`: `SELECT ... FROM guest WHERE email = ?`.
5. Controller applies `.map(guest -> ResponseEntity.ok(...))` or `.orElse(ResponseEntity.status(NOT_FOUND).body(...))`.

#### 3. Business Logic
Direct pass-through query by email (`GuestRepository.findByEmail`) and DTO mapping. Note: email matching depends on PostgreSQL string equality (case-sensitive unless normalized to lowercase on save/lookup).

#### 4. Database Interaction
* **Table:** `guest` in `guestDb`
* **Operation:** `SELECT` filtered by unique column `email` (indexed automatically by PostgreSQL because of the unique constraint).

#### 5. Sample Request & Response
**Request:** `GET http://localhost:8081/api/guests/email/john.doe@example.com`

**Response (`200 OK`):**
```json
{
  "success": true,
  "message": "Guest fetched successfully",
  "data": {
    "guestId": 1,
    "firstName": "John",
    "lastName": "Doe",
    "email": "john.doe@example.com",
    "phone": "1234567890",
    "userRole": "CUSTOMER",
    "createdAt": "2026-12-17 12:05:10",
    "updatedAt": "2026-12-17 12:05:10"
  }
}
```

#### 6. Exception Handling
* **Email Not Found (`404 Not Found`):** Returns `ApiResponse(false, "Guest not found", null)`.
* **Unexpected DB failure (`500 Internal Server Error`):** Caught by `GlobalExceptionHandler.handleAllExceptions`.

#### 7. Technical Concepts Used
* **Spring Data JPA Derived Query Methods:** Spring generates the JPQL/SQL query at startup by parsing `findByEmail` against `Guest.email`.
* **Java `Optional` Functional Composition:** `.map(...).orElse(...)` keeps the controller branchless.
* **Subtle Caveat:** In `orElse(ResponseEntity.status(...).body(...))`, the fallback `ResponseEntity` is eagerly evaluated even when the guest *is* found (`orElseGet(...)` avoids unnecessary object allocation).

#### Interview Questions (Get Guest by Email)
1. **Q:** What is the difference between `orElse(...)` and `orElseGet(...)` in `GuestController.getGuestByEmail`?
   * **A:** `orElse(...)` eagerly constructs the `404 ResponseEntity` even when the guest exists; `orElseGet(() -> ...)` evaluates lazily only when the `Optional` is empty.
2. **Q:** How does passing an email in a URL path (`/email/{email}`) behave with dots (`.com`) or special characters, and what would you improve?
   * **A:** Spring Boot 3+ no longer strips suffix file extensions by default so `.com` works, but emails with `+` or `%` require URL encoding. Using a query parameter (`GET /api/guests?email=...`) is more REST-idiomatic for search/filtering.

---

## Supporting Internal Components & Async Messaging

### A. Asynchronous Kafka Consumer ([KafkaConsumerService.java](file:///d:/Escape-Project/guest-service/src/main/java/com/imagica/guest_service/service/KafkaConsumerService.java))
Guest Service does **not** make synchronous Feign/RestTemplate calls to other services, and does **not** produce Kafka events. Instead, it **consumes** booking events asynchronously from `ticket-service`:

```java
@KafkaListener(topics = "ticket-events", groupId = "guest-service-group")
public void consumeTicketEvent(TicketBookedEvent event) {
    System.out.println("=========================================");
    System.out.println("GUEST SERVICE RECEIVED KAFKA EVENT: " + event);
    System.out.println("Total Spent: INR " + event.getTotalAmount());
    System.out.println("=========================================");
}
```
* **Cross-Service Interaction:**
  1. When `ticket-service` completes `POST /api/tickets/book`, `TicketServiceImpl` publishes a `TicketBookedEvent` JSON message to Kafka topic `"ticket-events"`.
  2. Spring Kafka's listener container in `guest-service` (configured in `application.properties`) polls `localhost:9092` under consumer group `guest-service-group` (`auto-offset-reset=earliest`).
  3. **Important Deserialization Detail:** Producer (`ticket-service`) and consumer (`guest-service`) define `TicketBookedEvent` in different Java packages. To prevent `ClassNotFoundException`, `application.properties` sets:
     * `spring.kafka.consumer.properties.spring.json.use.type.headers=false`
     * `spring.kafka.consumer.properties.spring.json.value.default.type=com.imagica.guest_service.dto.TicketBookedEvent`
     * `spring.kafka.consumer.properties.spring.json.trusted.packages=*`
* **Note on `README.md` vs. Code:** `README.md` mentions topic `ticket-booked`, whereas the actual code in both `ticket-service` and `guest-service` uses topic `"ticket-events"`.

### B. Unused / Legacy Artifacts Found in Code
* [javax/validation/Valid.java](file:///d:/Escape-Project/guest-service/src/main/java/javax/validation/Valid.java): An empty custom `@Valid` annotation left behind from migrating `javax.validation` → `jakarta.validation` (`GuestController` correctly imports `jakarta.validation.Valid`).
* [GuestRepository.findByPhone(String phone)](file:///d:/Escape-Project/guest-service/src/main/java/com/imagica/guest_service/repository/GuestRepository.java#L12): Defined in the repository interface, never invoked anywhere.
* [pom.xml](file:///d:/Escape-Project/guest-service/pom.xml): Includes `mysql-connector-j` alongside `postgresql`, plus `spring.main.allow-bean-definition-overriding=true` in `application.properties`.

---

## Implemented vs. Production-Ready Improvements

| Area | What Is Implemented Today | What Should Be Improved for Production |
| :--- | :--- | :--- |
| **Security & Passwords** | Plaintext password stored in `guest` table; `userRole` defaults to `CUSTOMER` | Hash passwords with `BCryptPasswordEncoder` (Spring Security); avoid returning/requiring password on profile updates |
| **Duplicate Handling** | Relies on DB unique constraint → throws `500 Internal Server Error` | Check `existsByEmail`/`existsByPhone` or handle `DataIntegrityViolationException` in `GlobalExceptionHandler` → return `409 Conflict` |
| **JPA Enum Mapping** | `private roleEnum userRole = roleEnum.CUSTOMER;` (uses `ORDINAL` `0`/`1`) | Add `@Enumerated(EnumType.STRING)` and `@Column(nullable = false)` + rename `roleEnum` → `Role` (Java PascalCase) |
| **Exception Handling** | Catch-all `@ExceptionHandler(Exception.class)` leaks `ex.getMessage()` as `500` | Introduce `ResourceNotFoundException` (`404`), `DuplicateResourceException` (`409`), handle `MethodArgumentTypeMismatchException` (`400`), hide internal exception strings in `500` |
| **Auditing & DB Schema** | Manual `LocalDateTime.now()`, `ddl-auto=update`, hardcoded DB password in `application.properties` | Use `@CreationTimestamp`/`@UpdateTimestamp` or JPA Auditing, Flyway/Liquibase migrations (`ddl-auto=validate`), and environment variables for credentials |
| **Kafka Consumer** | Logs `TicketBookedEvent` via `System.out.println`; no retry/DLT | Use SLF4J structured logging, persist guest booking summary/loyalty points idempotently, and configure `DefaultErrorHandler` + Dead Letter Topic (DLT) |
| **Observability & CORS** | Only Swagger/OpenAPI configured; no Actuator or CORS config | Add `spring-boot-starter-actuator` (`/actuator/health`) and explicit CORS/API Gateway routing |

---

## Overall Summary & Interview Preparation

### 1. Overall Architecture & Execution-Flow Summary
`guest-service` is a Spring Boot (`4.0.3`, Java 21) microservice running on port `8081` that owns guest identity data in PostgreSQL (`guestDb`). It exposes 4 synchronous REST endpoints under `/api/guests` following a standard **Controller → Service → Repository → PostgreSQL** layered architecture, with a static `GuestMapper` and a unified `ApiResponse<T>` envelope. Asynchronously, it participates in the event-driven architecture as a **Kafka consumer** listening to `"ticket-events"` to receive `TicketBookedEvent` notifications whenever `ticket-service` completes a booking.

### 2. Important Technical Concepts to Revise
* Spring MVC request lifecycle (`DispatcherServlet`, `@RestController`, `@PathVariable`, `@RequestBody`, `ResponseEntity`)
* Jakarta Bean Validation (`@Valid`, `@NotBlank`, `@Pattern`, `MethodArgumentNotValidException`)
* Global exception handling (`@ControllerAdvice` + `ResponseEntityExceptionHandler`)
* Spring Data JPA (`JpaRepository`, derived query methods, `GenerationType.IDENTITY`, `@UniqueConstraint`, `@Enumerated`)
* Hibernate persistence context, managed entities, dirty checking, and `@Transactional`
* Spring Kafka consumer mechanics (`@KafkaListener`, `group-id`, `auto-offset-reset`, `JsonDeserializer`, `use.type.headers=false`, `trusted.packages`)
* `@WebMvcTest` + `MockMvc` + `@MockBean` controller slice testing (as seen in [GuestControllerTest.java](file:///d:/Escape-Project/guest-service/src/test/java/com/imagica/guest_service/controller/GuestControllerTest.java))

### 3. 18 Potential Interview Questions (Based on This Implementation)

1. **Walk me through what happens from the moment `POST /api/guests` hits `guest-service` until the response returns.**
   * *Answer:* `DispatcherServlet` routes to `GuestController.createGuest`, Jackson deserializes `GuestRequestDTO`, `@Valid` validates constraints (throwing `MethodArgumentNotValidException` if invalid), `GuestService.createGuest` opens a `@Transactional` boundary, `GuestMapper` builds `Guest` with timestamps, `JpaRepository.save()` persists to PostgreSQL `guestDb` via `IDENTITY`, and `GuestResponseDTO` (without `password`) is wrapped in `ApiResponse` with `201 Created`.
2. **Why does `GuestController` use constructor injection without `@Autowired`?**
   * *Answer:* Since Spring 4.3, a bean with a single constructor automatically receives dependency injection without `@Autowired`. Constructor injection guarantees non-null dependencies (`final`-friendly) and makes unit testing easier without reflection.
3. **Why did `application.properties` configure `spring.json.use.type.headers=false` and `spring.json.value.default.type` for Kafka?**
   * *Answer:* Producer (`ticket-service`) and consumer (`guest-service`) have `TicketBookedEvent` in different packages (`com.imagica.ticket_service.dto` vs `com.imagica.guest_service.dto`). Ignoring `__TypeId__` type headers forces Jackson to deserialize directly into the consumer's local `TicketBookedEvent` class.
4. **What happens if `guest-service` receives a malformed Kafka message on `ticket-events` right now?**
   * *Answer:* Without a `DefaultErrorHandler` or Dead Letter Topic (DLT) / `ErrorHandlingDeserializer`, the listener container logs and retries deserialization/processing repeatedly, potentially blocking the partition.
5. **What is the difference between `@ControllerAdvice` and `@RestControllerAdvice`, and why does `GlobalExceptionHandler` extend `ResponseEntityExceptionHandler`?**
   * *Answer:* `@RestControllerAdvice` combines `@ControllerAdvice` + `@ResponseBody`. Here, `GlobalExceptionHandler` uses `@ControllerAdvice` but returns `ResponseEntity`, which serializes the body automatically. Extending `ResponseEntityExceptionHandler` provides built-in handling for standard Spring MVC exceptions (like `MethodArgumentNotValidException`, which it overrides).
6. **In `GuestController.createGuest`, validation happens before `createGuest()` runs, AND `Guest.password` also has `@Size` and `@Pattern`. Why are annotations on both?**
   * *Answer:* DTO annotations validate incoming HTTP payloads early at the web boundary; entity annotations trigger JPA Bean Validation right before `persist`/`update` as a persistence-layer safeguard (though in production, password hashing happens before entity persistence, which would break `@Size(max=64)`/`@Pattern` on the hashed string!).
7. **Why would hashing the password with BCrypt break the current `Guest` entity validation?**
   * *Answer:* A BCrypt hash is 60 characters and contains `$` and `/`, which passes length 8–64 only by luck and may fail the entity's `@Pattern` (requiring >=2 digits, etc.). Password regex belongs *only* on `GuestRequestDTO` (raw input), never on the entity storing the hash.
8. **How does `GuestControllerTest` test the controller without connecting to PostgreSQL or Kafka?**
   * *Answer:* It uses `@WebMvcTest(GuestController.class)`, which loads only the web MVC slice (controllers, `GlobalExceptionHandler`, Jackson), mocks `GuestService` via `@MockBean`, and sends simulated HTTP requests using `MockMvc`.
9. **What happens if `GuestServiceApplicationTests.contextLoads()` runs without PostgreSQL or Kafka running?**
   * *Answer:* `@SpringBootTest` loads the full application context, initializes JPA `DataSource` (connecting to `localhost:5000/guestDb`), and starts Kafka listener containers — so it fails unless DB/test profile (`H2` + Testcontainers/embedded Kafka) is configured.
10. **Why is `GenerationType.IDENTITY` used on `Guest.id`, and what is its performance trade-off in Hibernate?**
    * *Answer:* `IDENTITY` delegates ID generation to PostgreSQL's `SERIAL`/`IDENTITY` column. The trade-off is Hibernate cannot batch `INSERT` statements because it must execute the `INSERT` immediately to obtain the generated primary key.
11. **What happens if you update `Guest.userRole` in PostgreSQL or add a new enum value `STAFF` at index 0 of `roleEnum`?**
    * *Answer:* Because `@Enumerated(EnumType.STRING)` is missing, JPA stores ordinals (`0`, `1`). Adding `STAFF` first shifts `CUSTOMER` to `1` and `ADMIN` to `2`, corrupting all existing roles in the database.
12. **How does `GuestRepository` work when it's just an interface with no implementation class?**
    * *Answer:* At startup, Spring Data JPA creates a dynamic proxy backed by `SimpleJpaRepository` and parses derived method names (`findByEmail`, `findByPhone`) into JPQL queries automatically.
13. **What happens on `POST /api/guests` if a duplicate email is submitted, and how should it be fixed?**
    * *Answer:* PostgreSQL throws a unique constraint violation (`DataIntegrityViolationException`), which hits `GlobalExceptionHandler.handleAllExceptions` and returns `500`. Fix it by checking `guestRepository.findByEmail(...)` (or `existsByEmail`) and/or adding an `@ExceptionHandler(DataIntegrityViolationException.class)` returning `409 Conflict`.
14. **Why does `GuestService.updateGuest` ignore the `password` field even though `GuestRequestDTO` requires it?**
    * *Answer:* `updateGuest` only copies `firstName`, `lastName`, `email`, `phone`, and `updatedAt`. That creates an inconsistent API contract where clients must send a dummy/valid password that is silently discarded.
15. **What is the effect of `spring.jpa.hibernate.ddl-auto=update` in production vs. development?**
    * *Answer:* Convenient in dev because Hibernate auto-alters tables to match entities, but dangerous in production because it can miss column drops, data backfills, or lock large tables unpredictably. Production services use Flyway/Liquibase with `ddl-auto=validate`.
16. **How does `auto-offset-reset=earliest` affect `guest-service` when it joins Kafka?**
    * *Answer:* If consumer group `guest-service-group` has no committed offset for `"ticket-events"` yet, Kafka starts reading from the earliest available message in the topic rather than skipping earlier messages (`latest`). Once offsets are committed, it resumes from the last committed offset.
17. **What does `spring.main.allow-bean-definition-overriding=true` do, and why should you be careful with it?**
    * *Answer:* It lets a bean definition overwrite an existing bean with the same name instead of failing at startup. In larger apps it can mask accidental bean-name collisions and make wiring bugs harder to diagnose.
18. **Why does `GlobalExceptionHandler` return `ex.getMessage()` in `handleAllExceptions`, and is that safe in production?**
    * *Answer:* It helps during local debugging, but in production returning raw `ex.getMessage()` on `500` errors can leak internal SQL table names, constraint names, or stack details to callers; a generic error message + correlation ID should be returned instead while logging full details server-side.
