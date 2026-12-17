# Show Service — Endpoint & Architecture Reference

> **Service:** `show-service` · **Port:** `8082` · **Base Path:** `/api` · **Database:** `showDb` (PostgreSQL) · **Communication:** Synchronous REST (Feign target for `ticket-service`)

---

## Table of Contents

1. [Service Snapshot & Core Components](#service-snapshot--core-components)
2. [Database Schema & Entity Relationships](#database-schema--entity-relationships)
3. [Endpoints Quick Reference](#endpoints-quick-reference)
4. [Endpoint-by-Endpoint Deep Dive](#endpoint-by-endpoint-deep-dive)
   - [1. Get All Shows — `GET /api/shows`](#1-get-all-shows--get-apishows)
   - [2. Create Show — `POST /api/shows`](#2-create-show--post-apishows)
   - [3. Get Show by ID — `GET /api/shows/{id}`](#3-get-show-by-id--get-apishowsid)
   - [4. Update Show — `PUT /api/shows/{id}`](#4-update-show--put-apishowsid)
   - [5. Get Schedules by Show ID — `GET /api/shows/{id}/schedules`](#5-get-schedules-by-show-id--get-apishowsidschedules)
   - [6. Create Show Schedule — `POST /api/schedules`](#6-create-show-schedule--post-apischedules)
   - [7. Update Show Schedule — `PUT /api/schedules/{id}`](#7-update-show-schedule--put-apischedulesid)
   - [8. Get Seat Availability — `GET /api/schedules/{id}/availability`](#8-get-seat-availability--get-apischedulesidavailability)
   - [9. Create Seat Inventory — `POST /api/seat-inventory`](#9-create-seat-inventory--post-apiseat-inventory)
   - [10. Update Seat Inventory — `PUT /api/seat-inventory/{id}`](#10-update-seat-inventory--put-apiseat-inventoryid)
   - [11. Book Seats (Internal/Direct) — `POST /api/schedules/{id}/book-seats`](#11-book-seats-internaldirect--post-apischedulesidbook-seats)
5. [Cross-Service Interaction & Resilience (Ticket Service → Show Service)](#cross-service-interaction--resilience-ticket-service--show-service)
6. [Implemented vs. Production-Ready Improvements](#implemented-vs-production-ready-improvements)
7. [Overall Summary & Interview Preparation](#overall-summary--interview-preparation)
   - [Architecture & Execution-Flow Summary](#1-overall-architecture--execution-flow-summary)
   - [Technical Concepts to Revise](#2-important-technical-concepts-to-revise)
   - [18 Potential Interview Questions](#3-18-potential-interview-questions-based-on-this-implementation)

---

## Service Snapshot & Core Components

| Component | File / Location | Role |
| :--- | :--- | :--- |
| **Entry Point** | [ShowServiceApplication.java](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/ShowServiceApplication.java) | Bootstraps Spring Boot (`@SpringBootApplication()`; contains unused `DataSourceAutoConfiguration` import) |
| **Configuration** | [application.properties](file:///d:/Escape-Project/show-service/src/main/resources/application.properties) | Port `8082`, PostgreSQL `localhost:5000/showDb`, `ddl-auto=update`, Springdoc Swagger UI |
| **Build & Dependencies** | [pom.xml](file:///d:/Escape-Project/show-service/pom.xml) | Spring Boot `4.0.3`, Java 21, Actuator, WebMVC, Data JPA, Validation, Kafka (unused in code), PostgreSQL, Springdoc `2.8.5` |
| **OpenAPI / Swagger** | [SwaggerConfig.java](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/config/SwaggerConfig.java) | Exposes OpenAPI title `"Show Service API"` (note: description text and comment still reference Guest Service / port `8081`) |
| **Controller** | [ShowController.java](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/controller/ShowController.java) | Single REST controller (`@RequestMapping("/api")`) exposing all 11 endpoints |
| **Service Layer** | [ShowService.java](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/service/ShowService.java) | Business logic for shows, schedules, seat inventory, and transactional `bookSeats` |
| **Repositories** | [ShowRepository.java](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/repository/ShowRepository.java), [ShowScheduleRepository.java](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/repository/ShowScheduleRepository.java), [SeatInventoryRepository.java](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/repository/SeatInventoryRepository.java) | Three `JpaRepository` interfaces (`findByShowId`, `findByShowScheduleId`) |
| **Entities** | [Show.java](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/entity/Show.java), [ShowSchedule.java](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/entity/ShowSchedule.java), [SeatInventory.java](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/entity/SeatInventory.java) | Maps `show`, `show_schedule`, and `seat_inventory` tables |
| **DTOs & Mapper** | [ApiResponse.java](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/dto/ApiResponse.java), [ShowRequestDTO.java](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/dto/ShowRequestDTO.java), [ShowResponseDTO.java](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/dto/ShowResponseDTO.java), [ShowScheduleRequestDTO.java](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/dto/ShowScheduleRequestDTO.java), [ShowScheduleResponseDTO.java](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/dto/ShowScheduleResponseDTO.java), [SeatInventoryRequestDTO.java](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/dto/SeatInventoryRequestDTO.java), [SeatInventoryResponseDTO.java](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/dto/SeatInventoryResponseDTO.java), [ShowMapper.java](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/mapper/ShowMapper.java) | Unvalidated POJO DTOs + static mapping helpers |
| **Exception Handling** | *None implemented* | No `@RestControllerAdvice`; unhandled `RuntimeException`s fall through to Spring Boot's default `/error` (`500`) |

---

## Database Schema & Entity Relationships

```
show (1) ────────< (N) show_schedule (1) ──────── (1) seat_inventory
  id (PK)               id (PK)                     id (PK)
  name                  show_id (FK -> show.id)     schedule_id (FK, UNIQUE -> show_schedule.id)
  description           show_date (LocalDate)       available_seats
  duration_minutes      start_time (LocalTime)      reserved_seats
  category              end_time (LocalTime)
                        total_seats
```

* `ShowSchedule.show` uses `@ManyToOne(fetch = FetchType.LAZY)` with `@JoinColumn(name = "show_id", nullable = false)`.
* `SeatInventory.showSchedule` uses `@OneToOne(fetch = FetchType.LAZY)` with `@JoinColumn(name = "schedule_id", nullable = false, unique = true)`.
* **Note:** Creating a `ShowSchedule` does **not** automatically create a `SeatInventory` row—you must call `POST /api/seat-inventory` separately before booking seats.

---

## Endpoints Quick Reference

| # | Method | Path | Purpose | Success Status | Handler Method |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | `GET` | `/api/shows` | List all shows | `200 OK` | `ShowController.getAllShows` |
| 2 | `POST` | `/api/shows` | Create a new show | `201 Created` | `ShowController.createShow` |
| 3 | `GET` | `/api/shows/{id}` | Get show by ID | `200 OK` / `404` | `ShowController.getShowById` |
| 4 | `PUT` | `/api/shows/{id}` | Update show by ID | `200 OK` | `ShowController.updateShow` |
| 5 | `GET` | `/api/shows/{id}/schedules` | List schedules for a show | `200 OK` | `ShowController.getSchedulesByShowId` |
| 6 | `POST` | `/api/schedules` | Create a show schedule | `201 Created` | `ShowController.createShowSchedule` |
| 7 | `PUT` | `/api/schedules/{id}` | Update a show schedule | `200 OK` | `ShowController.updateShowSchedule` |
| 8 | `GET` | `/api/schedules/{id}/availability` | Check seat inventory for schedule | `200 OK` / `404` | `ShowController.getSeatAvailabilityByScheduleId` |
| 9 | `POST` | `/api/seat-inventory` | Initialize seat inventory | `201 Created` | `ShowController.createSeatInventory` |
| 10 | `PUT` | `/api/seat-inventory/{id}` | Update seat inventory by ID | `200 OK` | `ShowController.updateSeatInventory` |
| 11 | `POST` | `/api/schedules/{id}/book-seats` | Deduct seats (called by Ticket Service) | `200 OK` | `ShowController.bookSeats` |

*(Actuator default endpoint `GET /actuator/health` is also available because `spring-boot-starter-actuator` is on the classpath.)*

---

## Endpoint-by-Endpoint Deep Dive

### 1. Get All Shows — `GET /api/shows`

#### Overview
Retrieves the complete catalog of theme park shows stored in `showDb`. `ShowController.getAllShows()` delegates to `ShowService.getAllShows()`, which queries all rows from `ShowRepository`, maps each `Show` entity to `ShowResponseDTO` via `ShowMapper`, and returns the list inside `ApiResponse<List<ShowResponseDTO>>`. If no shows exist, it returns `200 OK` with an empty list `[]`.

#### 1. Endpoint Details
* **Method & URL:** `GET http://localhost:8082/api/shows`
* **Purpose:** List every show in the catalog.
* **Parameters / Headers / Body:** None.

#### 2. Step-by-Step Internal Execution Flow
1. `DispatcherServlet` routes `GET /api/shows` to `ShowController.getAllShows()` ([ShowController.java#L36-L42](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/controller/ShowController.java#L36-L42)).
2. Calls `showService.getAllShows()`.
3. `ShowService` executes `showRepository.findAll()` and streams the `List<Show>` through `ShowMapper::toShowResponseDTO` ([ShowService.java#L128-L133](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/service/ShowService.java#L128-L133)).
4. Controller wraps the list in `new ApiResponse<>(true, "Shows fetched successfully", shows)` and returns `200 OK`.

#### 3. Business Logic
Pure read + stream projection (`stream().map(ShowMapper::toShowResponseDTO).collect(Collectors.toList())`). No pagination, sorting, or filtering is implemented.

#### 4. Database Interaction
* **Database / Table:** `showDb` → `show`
* **Operation:** `SELECT id, category, description, duration_minutes, name FROM show`

#### 5. Sample Request & Response
**Request:** `GET http://localhost:8082/api/shows`

**Response (`200 OK`):**
```json
{
  "success": true,
  "message": "Shows fetched successfully",
  "data": [
    {
      "id": 1,
      "name": "Magic Show",
      "description": "An amazing illusion show for all ages",
      "durationMinutes": 60,
      "category": "Entertainment"
    }
  ]
}
```

#### 6. Exception Handling
* No custom error handling; database connectivity issues bubble up as `500 Internal Server Error` via Spring Boot's default error handler.

#### 7. Technical Concepts Used
* **Java Streams & Method References:** Cleanly transforms entities to DTOs.
* **Implemented vs. Production:** Returning unbounded `findAll()` works for small catalogs, but production endpoints should accept `Pageable` (`Page<ShowResponseDTO>`) and `@Transactional(readOnly = true)`.

#### Interview Questions (Get All Shows)
1. **Q:** Why can `findAll()` without pagination cause an outage in production?
   * **A:** If the table grows large, loading every row into JVM heap at once spikes memory, slows GC, and saturates network/DB bandwidth. Using Spring Data `Pageable` executes `LIMIT/OFFSET` (or keyset pagination).

---

### 2. Create Show — `POST /api/shows`

#### Overview
Adds a new show to the catalog in `showDb`. Jackson binds the incoming JSON into `ShowRequestDTO` (no `@Valid` annotation is present on the controller parameter), `ShowMapper.toEntity` builds a `Show` entity, and `ShowRepository.save` inserts the record into PostgreSQL. The persisted entity with its generated `id` is returned inside `ApiResponse` with `201 Created`.

#### 1. Endpoint Details
* **Method & URL:** `POST http://localhost:8082/api/shows`
* **Purpose:** Create a new show entry.
* **Headers:** `Content-Type: application/json`
* **Request Body (`ShowRequestDTO`):**
  * `name` (`String` — DB column is `nullable = false`)
  * `description` (`String` — nullable)
  * `durationMinutes` (`Integer` — DB column is `nullable = false`)
  * `category` (`String` — nullable)

#### 2. Step-by-Step Internal Execution Flow
1. `ShowController.createShow(@RequestBody ShowRequestDTO showRequestDTO)` receives the request ([ShowController.java#L44-L50](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/controller/ShowController.java#L44-L50)). *(Note: No `@Valid` check runs.)*
2. Calls `showService.createShow(showRequestDTO)`.
3. `ShowMapper.toEntity` copies all 4 fields into a new `Show` instance ([ShowService.java#L40-L45](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/service/ShowService.java#L40-L45)).
4. `showRepository.save(show)` inserts the row into `show` (`GenerationType.IDENTITY`).
5. `ShowMapper.toShowResponseDTO(savedShow)` builds the response DTO, and controller returns `201 Created`.

#### 3. Business Logic
Straight DTO → Entity → DB Insert → DTO projection without validation checks on `name` blankness or `durationMinutes > 0`.

#### 4. Database Interaction
* **Table:** `show` in `showDb`
* **Operation:** `INSERT INTO show (category, description, duration_minutes, name) VALUES (?, ?, ?, ?)`

#### 5. Sample Request & Response
**Request:**
```json
{
  "name": "Magic Show",
  "description": "An amazing illusion show for all ages",
  "durationMinutes": 60,
  "category": "Entertainment"
}
```
**Response (`201 Created`):**
```json
{
  "success": true,
  "message": "Show created successfully",
  "data": {
    "id": 1,
    "name": "Magic Show",
    "description": "An amazing illusion show for all ages",
    "durationMinutes": 60,
    "category": "Entertainment"
  }
}
```

#### 6. Exception Handling
* **Null `name` or `durationMinutes`:** Because there is no `@Valid` on `ShowRequestDTO`, the null value reaches PostgreSQL, violating `NOT NULL` and throwing `DataIntegrityViolationException` → **`500 Internal Server Error`** (no `@RestControllerAdvice`).

#### 7. Technical Concepts Used
* **`GenerationType.IDENTITY`:** Relies on PostgreSQL `BIGSERIAL`/`IDENTITY` column for primary key assignment.
* **No `@Transactional` on `createShow`:** `SimpleJpaRepository.save()` already carries `@Transactional` by default, so a single `save()` call still executes inside a transaction.

#### Interview Questions (Create Show)
1. **Q:** Why does `showRepository.save(show)` still execute inside a transaction even though `ShowService.createShow` has no `@Transactional`?
   * **A:** Spring Data JPA's `SimpleJpaRepository` marks `save()` with `@Transactional`. However, if `createShow` made multiple repository calls without `@Transactional` at the service level, each call would run in its own separate transaction (no cross-call atomicity).

---

### 3. Get Show by ID — `GET /api/shows/{id}`

#### Overview
Fetches a single show by its primary key. `ShowService.getShowById` returns `Optional<ShowResponseDTO>`, and `ShowController` explicitly checks `showOpt.isPresent()` to return either `200 OK` or `404 Not Found` wrapped in `ApiResponse`.

#### 1. Endpoint Details
* **Method & URL:** `GET http://localhost:8082/api/shows/{id}`
* **Path Parameter:** `id` (`Long`)

#### 2. Step-by-Step Internal Execution Flow
1. `ShowController.getShowById(@PathVariable Long id)` delegates to `showService.getShowById(id)` ([ShowController.java#L52-L64](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/controller/ShowController.java#L52-L64)).
2. `ShowService` executes `showRepository.findById(id).map(ShowMapper::toShowResponseDTO)`.
3. If present, controller returns `200 OK` with `ApiResponse(true, "Show details fetched successfully", showOpt.get())`; otherwise `404 Not Found` with `ApiResponse(false, "Show not found", null)`.

#### 3. Business Logic
Primary-key lookup and DTO projection.

#### 4. Database Interaction
* **Table:** `show` in `showDb`
* **Operation:** `SELECT ... FROM show WHERE id = ?`

#### 5. Sample Request & Response
**Request:** `GET http://localhost:8082/api/shows/1`

**Response (`200 OK`):**
```json
{
  "success": true,
  "message": "Show details fetched successfully",
  "data": {
    "id": 1,
    "name": "Magic Show",
    "description": "An amazing illusion show for all ages",
    "durationMinutes": 60,
    "category": "Entertainment"
  }
}
```
**Response when missing (`404 Not Found`):**
```json
{
  "success": false,
  "message": "Show not found",
  "data": null
}
```

#### 6. Exception Handling
* **Missing Show:** Gracefully handled with `404 Not Found` via `Optional`.
* **Invalid Path Type (e.g., `/api/shows/abc`):** Spring throws `MethodArgumentTypeMismatchException` → `400 Bad Request` via default Spring Boot error handling (since there is no catch-all `Exception.class` handler here).

#### 7. Technical Concepts Used
* **Explicit `Optional` Branching vs. Exception-Driven Flow:** Works cleanly for reads, though inconsistent with `updateShow` (which throws `RuntimeException` when missing).

#### Interview Questions (Get Show by ID)
1. **Q:** Compare returning `Optional` to the controller vs. throwing `ShowNotFoundException` from the service.
   * **A:** Returning `Optional` forces every controller method to duplicate `if (opt.isPresent())` 404 boilerplate; throwing a domain exception from the service and handling it once in `@RestControllerAdvice` keeps controllers thin and error formats uniform.

---

### 4. Update Show — `PUT /api/shows/{id}`

#### Overview
Replaces an existing show's `name`, `description`, `durationMinutes`, and `category`. Unlike `getShowById`, `ShowService.updateShow` throws `new RuntimeException("Show not found with id: " + id)` if the show doesn't exist, mutates the loaded entity, and calls `showRepository.save(show)`.

#### 1. Endpoint Details
* **Method & URL:** `PUT http://localhost:8082/api/shows/{id}`
* **Path Parameter:** `id` (`Long`)
* **Headers:** `Content-Type: application/json`
* **Request Body:** `ShowRequestDTO` (`name`, `description`, `durationMinutes`, `category`)

#### 2. Step-by-Step Internal Execution Flow
1. `ShowController.updateShow(@PathVariable Long id, @RequestBody ShowRequestDTO showRequestDTO)` calls `showService.updateShow(id, showRequestDTO)` ([ShowController.java#L104-L110](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/controller/ShowController.java#L104-L110)).
2. `ShowService.updateShow` queries `showRepository.findById(id)` ([ShowService.java#L65-L75](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/service/ShowService.java#L65-L75)).
3. If not found, throws `RuntimeException("Show not found with id: " + id)`.
4. If found, overwrites all 4 fields on `Show` and calls `showRepository.save(show)`.
5. Maps updated `Show` to `ShowResponseDTO` and returns `200 OK`.

#### 3. Business Logic
Full-field overwrite (`setName`, `setDescription`, `setDurationMinutes`, `setCategory`). Because there is no `@Transactional` on `updateShow`, `findById` runs in one short transaction and `save()` runs in a second transaction (causing Hibernate `EntityManager.merge()`).

#### 4. Database Interaction
* **Table:** `show` in `showDb`
* **Operations:** `SELECT ... FROM show WHERE id = ?` followed by `UPDATE show SET category=?, description=?, duration_minutes=?, name=? WHERE id=?`.

#### 5. Sample Request & Response
**Request:**
```json
{
  "name": "Grand Magic Show",
  "description": "An updated description for the magic show",
  "durationMinutes": 90,
  "category": "Entertainment"
}
```
**Response (`200 OK`):**
```json
{
  "success": true,
  "message": "Show updated successfully",
  "data": {
    "id": 1,
    "name": "Grand Magic Show",
    "description": "An updated description for the magic show",
    "durationMinutes": 90,
    "category": "Entertainment"
  }
}
```

#### 6. Exception Handling
* **Show Not Found (`500 Internal Server Error`):** `ShowService` throws a raw `RuntimeException`. Without a `@RestControllerAdvice`, Spring returns `500` instead of `404`.

#### 7. Technical Concepts Used
* **`save()` Outside `@Transactional`:** Calling `save()` on a detached entity returned from an earlier non-transactional `findById` triggers `EntityManager.merge()`, which executes an extra `SELECT` before the `UPDATE` (if Open-in-View isn't keeping the session open).

#### Interview Questions (Update Show)
1. **Q:** Why does `PUT /api/shows/999` return `500` in this service while `GET /api/shows/999` returns `404`?
   * **A:** `getShowById` returns `Optional.empty()` and `ShowController` builds a `404` response, whereas `updateShow` throws `new RuntimeException(...)` with no `@RestControllerAdvice` to translate it into `404`.

---

### 5. Get Schedules by Show ID — `GET /api/shows/{id}/schedules`

#### Overview
Lists every scheduled slot (`ShowSchedule`) associated with a given show. `ShowScheduleRepository.findByShowId(showId)` uses Spring Data JPA's property-traversal derived query (`ShowSchedule.show.id`) and maps each result into `ShowScheduleResponseDTO`.

#### 1. Endpoint Details
* **Method & URL:** `GET http://localhost:8082/api/shows/{id}/schedules`
* **Path Parameter:** `id` (`Long` — represents `showId`)

#### 2. Step-by-Step Internal Execution Flow
1. `ShowController.getSchedulesByShowId(@PathVariable Long id)` calls `showService.getSchedulesByShowId(id)` ([ShowController.java#L66-L72](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/controller/ShowController.java#L66-L72)).
2. `ShowScheduleRepository.findByShowId(showId)` queries `show_schedule` where `show_id = ?` ([ShowScheduleRepository.java#L11](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/repository/ShowScheduleRepository.java#L11)).
3. `ShowMapper.toShowScheduleResponseDTO` reads `schedule.getShow().getId()` to populate `showId` ([ShowMapper.java#L57-L69](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/mapper/ShowMapper.java#L57-L69)).
4. Returns `200 OK` with `ApiResponse<List<ShowScheduleResponseDTO>>`.

#### 3. Business Logic
* Note: It does **not** verify whether the parent `Show` exists—if `showId` doesn't exist, it returns `200 OK` with `data: []`.
* **Hibernate Lazy Proxy Subtlety:** `ShowSchedule.show` is `FetchType.LAZY`, and `getSchedulesByShowId` has no `@Transactional`. Calling `schedule.getShow().getId()` works without triggering an N+1 query because Hibernate's proxy stores the FK identifier `id` directly (and `open-in-view=true` keeps the session open during the HTTP request).

#### 4. Database Interaction
* **Table:** `show_schedule` in `showDb`
* **Operation:** `SELECT ... FROM show_schedule WHERE show_id = ?`

#### 5. Sample Request & Response
**Request:** `GET http://localhost:8082/api/shows/1/schedules`

**Response (`200 OK`):**
```json
{
  "success": true,
  "message": "Schedules fetched successfully",
  "data": [
    {
      "id": 1,
      "showId": 1,
      "showDate": "2026-12-20",
      "startTime": "18:00:00",
      "endTime": "19:00:00",
      "totalSeats": 100
    }
  ]
}
```

#### 6. Exception Handling
* No custom validation on `{id}` existence; returns `[]` if none found.

#### 7. Technical Concepts Used
* **Spring Data JPA Nested Property Query (`findByShowId`):** Traverses `ShowSchedule.show.id` automatically via FK `show_id`.
* **`FetchType.LAZY` & Hibernate Proxy ID Access:** Calling `.getId()` on a lazy proxy avoids extra SQL queries unlike calling `.getName()`.

#### Interview Questions (Get Show Schedules)
1. **Q:** Does `schedule.getShow().getId()` trigger an extra `SELECT` against the `show` table?
   * **A:** Typically no in Hibernate, because the foreign key (`show_id`) is already stored on `show_schedule` and held as the identifier inside the Hibernate proxy, so calling the `@Id` getter doesn't initialize the proxy (unless `AccessType.FIELD` triggers initialization depending on configuration—even then `open-in-view=true` prevents `LazyInitializationException`).

---

### 6. Create Show Schedule — `POST /api/schedules`

#### Overview
Creates a date/time slot for an existing show. First, `ShowService` looks up the parent `Show` by `showId` so the `show_schedule.show_id` foreign key points to a valid `Show`. Then it maps `ShowScheduleRequestDTO` (`LocalDate`, `LocalTime`, `totalSeats`) into `ShowSchedule` and persists it in `showDb` (`201 Created`).

#### 1. Endpoint Details
* **Method & URL:** `POST http://localhost:8082/api/schedules`
* **Headers:** `Content-Type: application/json`
* **Request Body (`ShowScheduleRequestDTO`):**
  * `showId` (`Long`)
  * `showDate` (`LocalDate`, e.g., `"2026-12-20"`)
  * `startTime` (`LocalTime`, e.g., `"18:00:00"`)
  * `endTime` (`LocalTime`, e.g., `"19:00:00"`)
  * `totalSeats` (`Integer`)

#### 2. Step-by-Step Internal Execution Flow
1. `ShowController.createShowSchedule` binds JSON into `ShowScheduleRequestDTO` ([ShowController.java#L88-L94](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/controller/ShowController.java#L88-L94)).
2. `ShowService.createShowSchedule` calls `showRepository.findById(requestDTO.getShowId())` ([ShowService.java#L47-L54](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/service/ShowService.java#L47-L54)).
3. Throws `RuntimeException("Show not found with id: ...")` if missing.
4. `ShowMapper.toEntity(requestDTO, show)` attaches the `Show` reference and schedule fields.
5. `showScheduleRepository.save(schedule)` inserts into `show_schedule` and returns `201 Created`.

#### 3. Business Logic
* Verifies parent `Show` exists.
* **Missing Validations:** Does not check `endTime.isAfter(startTime)`, future `showDate`, `totalSeats > 0`, or overlapping schedules. Also does **not** automatically initialize `SeatInventory`.

#### 4. Database Interaction
* **Tables:** `show` (read), `show_schedule` (insert) in `showDb`

#### 5. Sample Request & Response
**Request:**
```json
{
  "showId": 1,
  "showDate": "2026-12-20",
  "startTime": "18:00:00",
  "endTime": "19:00:00",
  "totalSeats": 100
}
```
**Response (`201 Created`):**
```json
{
  "success": true,
  "message": "Show schedule created successfully",
  "data": {
    "id": 1,
    "showId": 1,
    "showDate": "2026-12-20",
    "startTime": "18:00:00",
    "endTime": "19:00:00",
    "totalSeats": 100
  }
}
```

#### 6. Exception Handling
* Missing `showId` → `RuntimeException` → `500 Internal Server Error`.
* Invalid date/time format → Jackson `InvalidFormatException` → `400 Bad Request`.

#### 7. Technical Concepts Used
* **Foreign-Key Association Persistence:** Loading the parent entity via `findById` (or `getReferenceById` when only FK binding is needed) before saving the child.

#### Interview Questions (Create Show Schedule)
1. **Q:** How could you avoid the `SELECT` query on `show` when linking `ShowSchedule` to an existing `showId`?
   * **A:** Using `showRepository.getReferenceById(showId)` returns a lazy proxy with just the ID without hitting the database until `INSERT`, letting PostgreSQL's FK constraint reject nonexistent `show_id`s (though catching the resulting FK exception cleanly is needed).

---

### 7. Update Show Schedule — `PUT /api/schedules/{id}`

#### Overview
Updates an existing schedule's date, time window, total seats, and optionally reassigns it to a different `showId`. `ShowService.updateShowSchedule` fetches the schedule by `{id}`, checks if `requestDTO.getShowId()` differs from `schedule.getShow().getId()` (fetching the new `Show` only if changed), updates all fields, and saves.

#### 1. Endpoint Details
* **Method & URL:** `PUT http://localhost:8082/api/schedules/{id}`
* **Path Parameter:** `id` (`Long` — schedule ID)
* **Request Body:** `ShowScheduleRequestDTO`

#### 2. Step-by-Step Internal Execution Flow
1. `ShowController.updateShowSchedule` calls `showService.updateShowSchedule(id, requestDTO)` ([ShowController.java#L112-L118](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/controller/ShowController.java#L112-L118)).
2. Fetches `ShowSchedule` via `showScheduleRepository.findById(id)` (throws `RuntimeException` if absent) ([ShowService.java#L77-L94](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/service/ShowService.java#L77-L94)).
3. If `requestDTO.getShowId() != null && !requestDTO.getShowId().equals(schedule.getShow().getId())`, fetches the new `Show` and updates `schedule.setShow(show)`.
4. Updates `showDate`, `startTime`, `endTime`, `totalSeats` and calls `showScheduleRepository.save(schedule)`.

#### 3. Business Logic
* Conditional parent reassignment optimization (avoids querying `showRepository` if `showId` didn't change).
* **Gap:** Updating `totalSeats` here does **not** sync or validate against `seat_inventory.available_seats + reserved_seats`.

#### 4. Database Interaction
* **Tables:** `show_schedule` (`SELECT`, `UPDATE`), and `show` (`SELECT` only if `showId` changed).

#### 5. Sample Request & Response
**Request (`PUT http://localhost:8082/api/schedules/1`):**
```json
{
  "showId": 1,
  "showDate": "2026-12-21",
  "startTime": "20:00:00",
  "endTime": "21:00:00",
  "totalSeats": 120
}
```
**Response (`200 OK`):**
```json
{
  "success": true,
  "message": "Show schedule updated successfully",
  "data": {
    "id": 1,
    "showId": 1,
    "showDate": "2026-12-21",
    "startTime": "20:00:00",
    "endTime": "21:00:00",
    "totalSeats": 120
  }
}
```

#### 6. Exception Handling
* Schedule or new Show not found → `RuntimeException` → `500 Internal Server Error`.

#### 7. Technical Concepts Used
* **Conditional Relationship Rebinding & Dirty Checking:** Only resolves new FK entity when ID changes.

#### Interview Questions (Update Show Schedule)
1. **Q:** What data inconsistency can happen if an admin updates `totalSeats` on a schedule?
   * **A:** `SeatInventory` tracks `availableSeats` and `reservedSeats` separately, so changing `totalSeats` on `ShowSchedule` won't automatically adjust `SeatInventory`. Both should either live together or be reconciled inside one transaction.

---

### 8. Get Seat Availability — `GET /api/schedules/{id}/availability`

#### Overview
Returns the current `availableSeats` and `reservedSeats` for a schedule. `ShowService` queries `SeatInventoryRepository.findByShowScheduleId(scheduleId)` and returns an `Optional<SeatInventoryResponseDTO>`, allowing `ShowController` to respond with `200 OK` or `404 Not Found` if inventory hasn't been created for that schedule.

#### 1. Endpoint Details
* **Method & URL:** `GET http://localhost:8082/api/schedules/{id}/availability`
* **Path Parameter:** `id` (`Long` — `scheduleId`)

#### 2. Step-by-Step Internal Execution Flow
1. `ShowController.getSeatAvailabilityByScheduleId(@PathVariable Long id)` calls `showService.getSeatAvailabilityByScheduleId(id)` ([ShowController.java#L74-L86](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/controller/ShowController.java#L74-L86)).
2. `SeatInventoryRepository.findByShowScheduleId(scheduleId)` queries `seat_inventory` where `schedule_id = ?`.
3. Maps `SeatInventory` → `SeatInventoryResponseDTO` (`id`, `scheduleId`, `availableSeats`, `reservedSeats`).
4. Returns `200 OK` if present, or `404 Not Found` (`"Seat inventory not found for schedule"`).

#### 3. Business Logic
Direct inventory lookup by `scheduleId`.

#### 4. Database Interaction
* **Table:** `seat_inventory` in `showDb`
* **Operation:** `SELECT ... FROM seat_inventory WHERE schedule_id = ?`

#### 5. Sample Request & Response
**Request:** `GET http://localhost:8082/api/schedules/1/availability`

**Response (`200 OK`):**
```json
{
  "success": true,
  "message": "Seat availability fetched successfully",
  "data": {
    "id": 1,
    "scheduleId": 1,
    "availableSeats": 98,
    "reservedSeats": 2
  }
}
```

#### 6. Exception Handling
* Missing inventory → `404 Not Found` with `ApiResponse(false, "Seat inventory not found for schedule", null)`.

#### 7. Technical Concepts Used
* **`@OneToOne` Unique FK Lookup:** `SeatInventory.showSchedule` has `unique = true`, guaranteeing at most one inventory record per schedule.

#### Interview Questions (Seat Availability)
1. **Q:** Why can a valid `ShowSchedule` still return `404` on `/api/schedules/{id}/availability`?
   * **A:** Because `createShowSchedule` doesn't auto-create a `SeatInventory` row—a separate `POST /api/seat-inventory` call is required first.

---

### 9. Create Seat Inventory — `POST /api/seat-inventory`

#### Overview
Initializes seat counts (`availableSeats`, `reservedSeats`) for an existing `ShowSchedule`. This step is mandatory before `book-seats` (and therefore `ticket-service` booking) can succeed for that schedule.

#### 1. Endpoint Details
* **Method & URL:** `POST http://localhost:8082/api/seat-inventory`
* **Request Body (`SeatInventoryRequestDTO`):** `scheduleId` (`Long`), `availableSeats` (`Integer`), `reservedSeats` (`Integer`)

#### 2. Step-by-Step Internal Execution Flow
1. `ShowController.createSeatInventory` calls `showService.createSeatInventory(requestDTO)` ([ShowController.java#L96-L102](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/controller/ShowController.java#L96-L102)).
2. Looks up `ShowSchedule` via `showScheduleRepository.findById(requestDTO.getScheduleId())` ([ShowService.java#L56-L63](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/service/ShowService.java#L56-L63)).
3. Maps via `ShowMapper.toEntity(requestDTO, schedule)` and inserts into `seat_inventory` (`201 Created`).

#### 3. Business Logic
* Validates schedule exists.
* **Gap:** Does not validate `availableSeats + reservedSeats == schedule.getTotalSeats()`, nor check if inventory already exists for `scheduleId` before hitting the DB `unique` constraint.

#### 4. Database Interaction
* **Tables:** `show_schedule` (read), `seat_inventory` (insert) in `showDb`

#### 5. Sample Request & Response
**Request:**
```json
{
  "scheduleId": 1,
  "availableSeats": 100,
  "reservedSeats": 0
}
```
**Response (`201 Created`):**
```json
{
  "success": true,
  "message": "Seat inventory created successfully",
  "data": {
    "id": 1,
    "scheduleId": 1,
    "availableSeats": 100,
    "reservedSeats": 0
  }
}
```

#### 6. Exception Handling
* Schedule missing → `RuntimeException` → `500`.
* Duplicate `scheduleId` → PostgreSQL unique constraint violation (`DataIntegrityViolationException`) → `500`.

#### 7. Technical Concepts Used
* **`@OneToOne` Ownership:** `SeatInventory` owns the foreign key `schedule_id` (`unique = true`), enforcing 1-to-1 cardinality at the database level.

#### Interview Questions (Create Seat Inventory)
1. **Q:** In a `@OneToOne` JPA relationship, which side holds the foreign key?
   * **A:** The side with `@JoinColumn` (`SeatInventory` holds `schedule_id` with `unique = true`). Since `ShowSchedule` doesn't even declare a bidirectional `@OneToOne(mappedBy = ...)`, this is a unidirectional `@OneToOne`.

---

### 10. Update Seat Inventory — `PUT /api/seat-inventory/{id}`

#### Overview
Updates `availableSeats`, `reservedSeats`, and optionally the linked `scheduleId` on an existing `SeatInventory` row identified by its primary key `{id}`.

#### 1. Endpoint Details
* **Method & URL:** `PUT http://localhost:8082/api/seat-inventory/{id}`
* **Path Parameter:** `id` (`Long` — `SeatInventory.id`)
* **Request Body:** `SeatInventoryRequestDTO` (`scheduleId`, `availableSeats`, `reservedSeats`)

#### 2. Step-by-Step Internal Execution Flow
1. `ShowController.updateSeatInventory` calls `showService.updateSeatInventory(id, requestDTO)` ([ShowController.java#L120-L126](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/controller/ShowController.java#L120-L126)).
2. Fetches `SeatInventory` by `id` (throws `RuntimeException` if absent) ([ShowService.java#L96-L111](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/service/ShowService.java#L96-L111)).
3. If `requestDTO.getScheduleId() != null` and differs from current schedule ID, loads the new `ShowSchedule`.
4. Overwrites `availableSeats` and `reservedSeats`, saves, and returns `200 OK`.

#### 3. Business Logic
Direct administrative override of seat counts; no check against negative counts or `totalSeats`.

#### 4. Database Interaction
* **Table:** `seat_inventory` (`SELECT`, `UPDATE`), plus `show_schedule` (`SELECT` if `scheduleId` changed).

#### 5. Sample Request & Response
**Request (`PUT http://localhost:8082/api/seat-inventory/1`):**
```json
{
  "scheduleId": 1,
  "availableSeats": 90,
  "reservedSeats": 10
}
```
**Response (`200 OK`):**
```json
{
  "success": true,
  "message": "Seat inventory updated successfully",
  "data": {
    "id": 1,
    "scheduleId": 1,
    "availableSeats": 90,
    "reservedSeats": 10
  }
}
```

#### 6. Exception Handling
* Inventory or schedule not found → `RuntimeException` → `500 Internal Server Error`.

#### 7. Technical Concepts Used
* **Admin Override vs. Domain Operations:** Direct CRUD updates on inventory conflict with transactional booking invariants if used concurrently with `bookSeats`.

#### Interview Questions (Update Seat Inventory)
1. **Q:** Why is exposing raw `PUT /api/seat-inventory/{id}` risky in a live ticketing system?
   * **A:** An admin overwrite of `availableSeats` can wipe out concurrent seat deductions from `bookSeats` (lost update). Adjustments should use relative deltas or locking.

---

### 11. Book Seats (Internal/Direct) — `POST /api/schedules/{id}/book-seats`

#### Overview
This is the **critical transactional endpoint** of `show-service`, invoked synchronously by `ticket-service` via OpenFeign whenever a guest books tickets. It looks up `SeatInventory` for the schedule, verifies enough seats are available, atomically decrements `availableSeats` and increments `reservedSeats` inside `@Transactional`, and saves the updated inventory.

#### 1. Endpoint Details
* **Method & URL:** `POST http://localhost:8082/api/schedules/{id}/book-seats?ticketCount={ticketCount}`
* **Purpose:** Reserve `ticketCount` seats for schedule `{id}`.
* **Path Parameter:** `id` (`Long` — `scheduleId`)
* **Query Parameter:** `ticketCount` (`int`, required `@RequestParam`)
* **Request Body:** None.

#### 2. Step-by-Step Internal Execution Flow
1. `ShowController.bookSeats(@PathVariable Long id, @RequestParam int ticketCount)` receives the call ([ShowController.java#L128-L134](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/controller/ShowController.java#L128-L134)).
2. Calls `showService.bookSeats(id, ticketCount)`.
3. Spring AOP begins a database transaction (`@Transactional` on `bookSeats`, [ShowService.java#L113-L126](file:///d:/Escape-Project/show-service/src/main/java/com/imagica/show_service/service/ShowService.java#L113-L126)).
4. Fetches `SeatInventory` via `seatInventoryRepository.findByShowScheduleId(scheduleId)`. Throws `RuntimeException("SeatInventory not found...")` if missing.
5. Checks `if (inventory.getAvailableSeats() < ticketCount)` → throws `RuntimeException("Not enough available seats")`.
6. Updates `availableSeats = availableSeats - ticketCount` and `reservedSeats = reservedSeats + ticketCount`.
7. Calls `seatInventoryRepository.save(inventory)` and commits the transaction.
8. Controller returns `200 OK` with `ApiResponse<Void>(true, "Seats booked successfully", null)`.

#### 3. Business Logic
```java
@org.springframework.transaction.annotation.Transactional
public void bookSeats(Long scheduleId, int ticketCount) {
    logger.info("Booking {} seats for schedule id: {}", ticketCount, scheduleId);
    SeatInventory inventory = seatInventoryRepository.findByShowScheduleId(scheduleId)
            .orElseThrow(() -> new RuntimeException("SeatInventory not found for schedule id: " + scheduleId));

    if (inventory.getAvailableSeats() < ticketCount) {
        throw new RuntimeException("Not enough available seats");
    }

    inventory.setAvailableSeats(inventory.getAvailableSeats() - ticketCount);
    inventory.setReservedSeats(inventory.getReservedSeats() + ticketCount);
    seatInventoryRepository.save(inventory);
}
```
* **Critical Bugs / Gaps Observed in Code:**
  1. **No `ticketCount > 0` check:** Passing `ticketCount = -5` passes `< ticketCount` and *adds* 5 to `availableSeats`!
  2. **Race condition (overselling):** Uses a plain `SELECT` without `@Lock(LockModeType.PESSIMISTIC_WRITE)` (`SELECT ... FOR UPDATE`), `@Version` (optimistic locking), or an atomic SQL `UPDATE seat_inventory SET available_seats = available_seats - :count ... WHERE schedule_id = :id AND available_seats >= :count`. Two concurrent requests reading `availableSeats = 2` can both pass the `if` check and oversell seats.
  3. **No seat-release endpoint:** When `ticket-service` cancels a booking (`PUT /api/tickets/{bookingId}/cancel`), `show-service` has no `release-seats` endpoint to return seats back to `availableSeats`.

#### 4. Database Interaction
* **Table:** `seat_inventory` in `showDb`
* **Operations:**
  1. `SELECT ... FROM seat_inventory WHERE schedule_id = ?`
  2. `UPDATE seat_inventory SET available_seats = ?, reserved_seats = ? WHERE id = ?`

#### 5. Sample Request & Response
**Request:** `POST http://localhost:8082/api/schedules/1/book-seats?ticketCount=2`

**Response (`200 OK`):**
```json
{
  "success": true,
  "message": "Seats booked successfully",
  "data": null
}
```

#### 6. Exception Handling
* **Missing `ticketCount` query param (`400 Bad Request`):** Handled by Spring WebMVC (`MissingServletRequestParameterException`).
* **Missing Inventory or Insufficient Seats (`500 Internal Server Error`):** Throws `RuntimeException`, returning `500`—which also counts as a failure in `ticket-service`'s Resilience4j circuit breaker!

#### 7. Technical Concepts Used
* **`@Transactional` Atomicity:** Guarantees `availableSeats` and `reservedSeats` update together or roll back on runtime exceptions.
* **Lost Update Anomaly & Concurrency Control:** Classic scenario requiring pessimistic locking, optimistic locking (`@Version`), or atomic conditional SQL updates.

#### Interview Questions (Book Seats)
1. **Q:** How can two concurrent users oversell seats in `ShowService.bookSeats`, and how do you fix it?
   * **A:** Both threads read `availableSeats = 2`, both pass `2 < 2 == false`, and the second `UPDATE` overwrites the first. Fix options: (a) `@Lock(LockModeType.PESSIMISTIC_WRITE)` on `findByShowScheduleId` (`SELECT ... FOR UPDATE`), (b) `@Version` optimistic locking with retry, or (c) single atomic query `@Modifying @Query("UPDATE SeatInventory s SET s.availableSeats = s.availableSeats - :count, s.reservedSeats = s.reservedSeats + :count WHERE s.showSchedule.id = :id AND s.availableSeats >= :count")`.
2. **Q:** Why is `ShowServiceClient` in `ticket-service` configured WITHOUT Resilience4j Retry on `bookSeats`?
   * **A:** Because `POST /api/schedules/{id}/book-seats` is **non-idempotent**—retrying after a read timeout could deduct seats twice for a single booking.

---

## Cross-Service Interaction & Resilience (Ticket Service → Show Service)

Although `show-service` makes **zero** outbound calls and produces/consumes **zero** Kafka events (despite `spring-boot-starter-kafka` being in `pom.xml`), it is the downstream dependency for **`ticket-service`**:

```
ticket-service (8083)                                  show-service (8082)
  TicketServiceImpl.bookTickets()
    └─> ShowServiceClient.bookSeats(id, count)  ──POST /api/schedules/{id}/book-seats──▶ ShowController.bookSeats()
          │  (OpenFeign + Resilience4j)                                                    └─▶ ShowService.bookSeats()
          ├─ TimeLimiter: 2s timeout                                                              └─▶ PostgreSQL showDb
          ├─ CircuitBreaker "show-service":
          │    50% failure over 10 calls (min 5) -> OPEN for 10s
          └─ Fallback: throws ServiceUnavailableException (HTTP 503)
```

* **Important Nuance:** Because `ShowService.bookSeats` returns `500 Internal Server Error` even for business errors like `"Not enough available seats"`, Feign treats `500` as a `FeignException`, which triggers `ticket-service`'s `ShowServiceClientFallbackFactory` → converts it into **`503 SERVICE_UNAVAILABLE`** and increments the Resilience4j failure rate! In production, business errors (`400`/`409`) should be returned distinctly and excluded from circuit breaker `recordExceptions` via a custom Feign `ErrorDecoder`.

---

## Implemented vs. Production-Ready Improvements

| Area | What Is Implemented Today | What Should Be Improved for Production |
| :--- | :--- | :--- |
| **Concurrency on `bookSeats`** | Plain `SELECT` + `UPDATE` inside `@Transactional` (vulnerable to overselling) | Use `@Lock(LockModeType.PESSIMISTIC_WRITE)`, `@Version`, or atomic conditional `UPDATE` |
| **Exception Handling** | No `@RestControllerAdvice`; `RuntimeException`s return `500` | Add `GlobalExceptionHandler` with `ResourceNotFoundException` (`404`), `InsufficientSeatsException` (`409`/`400`), `MethodArgumentNotValidException` (`400`) |
| **Input Validation** | `spring-boot-starter-validation` in `pom.xml`, but zero `@Valid` / constraint annotations on DTOs | Add `@NotBlank`, `@Min(1)`, `@FutureOrPresent`, and `ticketCount > 0` validation |
| **Booking Cancellation Sync** | No seat-release endpoint exists in `show-service` | Add `POST /api/schedules/{id}/release-seats` or consume `ticket-cancelled` Kafka events to restore `availableSeats` |
| **Schedule ↔ Inventory Lifecycle** | Separate manual `POST /api/seat-inventory` step required | Auto-create `SeatInventory` atomically inside `createShowSchedule` |
| **Unused Kafka Dependency** | `spring-boot-starter-kafka` in `pom.xml` with no producers/consumers | Remove unused dependency or implement event-driven seat release/updates |
| **Swagger / Config Hygiene** | `SwaggerConfig` description/URL comments reference Guest Service (`8081`); unused `DataSourceAutoConfiguration` import | Fix OpenAPI metadata and remove unused import; externalize DB password |

---

## Overall Summary & Interview Preparation

### 1. Overall Architecture & Execution-Flow Summary
`show-service` is a Spring Boot (`4.0.3`, Java 21) microservice on port `8082` managing the theme park show catalog, time schedules, and seat inventory in PostgreSQL (`showDb`). All 11 REST endpoints live in `ShowController` (`/api`), backed by `ShowService`, three Spring Data JPA repositories (`ShowRepository`, `ShowScheduleRepository`, `SeatInventoryRepository`), and `ShowMapper`. Its primary cross-service integration is serving as the synchronous REST target for `ticket-service`'s Resilience4j-protected OpenFeign client via `POST /api/schedules/{id}/book-seats`.

### 2. Important Technical Concepts to Revise
* JPA entity relationships (`@ManyToOne`, `@OneToOne`, `@JoinColumn`, `FetchType.LAZY`, unidirectional vs. bidirectional)
* Hibernate proxy behavior & Open Session in View (`spring.jpa.open-in-view`)
* Concurrency control in databases (Lost Update problem, Pessimistic Locking vs. Optimistic Locking `@Version`, Atomic SQL `UPDATE`)
* Spring `@Transactional` propagation and `SimpleJpaRepository` defaults
* OpenFeign + Resilience4j failure classification (`4xx` vs. `5xx`, circuit breaker `recordExceptions` vs. `ignoreExceptions`, non-idempotent `POST` retry hazards)
* Spring WebMVC parameter binding (`@PathVariable` vs. `@RequestParam` vs. `@RequestBody`) and `@RestControllerAdvice`

### 3. 18 Potential Interview Questions (Based on This Implementation)

1. **Explain the relationship between `Show`, `ShowSchedule`, and `SeatInventory` in `showDb`.**
   * *Answer:* `Show` to `ShowSchedule` is 1-to-Many (`show_schedule.show_id` FK), and `ShowSchedule` to `SeatInventory` is 1-to-1 (`seat_inventory.schedule_id` FK with `unique = true`).
2. **Why does `ShowMapper.toShowScheduleResponseDTO` work without throwing `LazyInitializationException` even though `ShowSchedule.show` is `FetchType.LAZY` and `getSchedulesByShowId` has no `@Transactional`?**
   * *Answer:* Two reasons: calling `.getId()` on a Hibernate proxy reads the FK identifier without needing full entity initialization, and Spring Boot enables `spring.jpa.open-in-view=true` by default, keeping the Hibernate `Session` open through controller serialization.
3. **What happens if `spring.jpa.open-in-view` is set to `false` and someone later changes `ShowMapper` to call `schedule.getShow().getName()`?**
   * *Answer:* It throws `LazyInitializationException` because `getSchedulesByShowId` is not `@Transactional`, so the session closes as soon as `findByShowId` returns. Fix by marking the service method `@Transactional(readOnly = true)` or using `JOIN FETCH` / `@EntityGraph`.
4. **How would you prevent overselling seats when 100 guests call `POST /api/schedules/1/book-seats?ticketCount=1` simultaneously?**
   * *Answer:* Replace the plain `findByShowScheduleId` + `save` with either a pessimistic write lock (`@Lock(LockModeType.PESSIMISTIC_WRITE)` → `SELECT ... FOR UPDATE`), optimistic locking (`@Version` on `SeatInventory` with bounded retry), or a single atomic `UPDATE seat_inventory SET available_seats = available_seats - :n, reserved_seats = reserved_seats + :n WHERE schedule_id = :id AND available_seats >= :n`.
5. **What bug occurs if someone sends `POST /api/schedules/1/book-seats?ticketCount=-10`?**
   * *Answer:* There is no `ticketCount > 0` check, so `availableSeats < -10` is false and `availableSeats` increases by 10 while `reservedSeats` decreases by 10.
6. **Why does `ShowService` only annotate `bookSeats` with `@Transactional` and not `createShowSchedule` or `updateShow`?**
   * *Answer:* `bookSeats` is the most critical read-then-write mutation. However, `updateShowSchedule` and `updateSeatInventory` also perform multiple reads/writes and should be `@Transactional` too for atomic consistency.
7. **What happens in `ticket-service` when `ShowService.bookSeats` throws `RuntimeException("Not enough available seats")`?**
   * *Answer:* Because `show-service` has no `@RestControllerAdvice`, Spring returns `500 Internal Server Error`. `ticket-service`'s Feign client treats `500` as a downstream failure, invokes `ShowServiceClientFallbackFactory` (`503 SERVICE_UNAVAILABLE`), and records a failure toward opening the `show-service` circuit breaker!
8. **How should `show-service` and `ticket-service` distinguish business failures (`Not enough seats`) from infrastructure failures (`show-service` down)?**
   * *Answer:* `show-service` should return `409 Conflict` / `400 Bad Request` via `@RestControllerAdvice`, and `ticket-service` should decode `4xx` into a business exception configured in Resilience4j `ignoreExceptions` so sold-out shows don't trip the circuit breaker for healthy requests.
9. **Why must `POST /api/seat-inventory` be called separately after `POST /api/schedules`?**
   * *Answer:* `createShowSchedule` only saves `ShowSchedule` and never creates a `SeatInventory` row. Calling `bookSeats` before creating inventory throws `"SeatInventory not found for schedule id"`.
10. **What is the difference between `@PathVariable` (`id`) and `@RequestParam` (`ticketCount`) in `ShowController.bookSeats`?**
    * *Answer:* `@PathVariable` extracts resource identifiers from the URL path (`/schedules/1/book-seats`), whereas `@RequestParam` binds query string parameters (`?ticketCount=2`).
11. **What happens if `PUT /api/schedules/1` updates `showId` to a `showId` that does not exist?**
    * *Answer:* `updateShowSchedule` detects `!requestDTO.getShowId().equals(schedule.getShow().getId())`, queries `showRepository.findById(...)`, throws `RuntimeException("Show not found...")`, and returns `500`.
12. **Why is `ShowServiceApplication` importing `DataSourceAutoConfiguration` when `@SpringBootApplication()` doesn't exclude it?**
    * *Answer:* It's an unused leftover import (likely from earlier setup before PostgreSQL was configured); Spring Boot still auto-configures the PostgreSQL `DataSource` from `application.properties`.
13. **What happens if two requests call `POST /api/seat-inventory` for the same `scheduleId`?**
    * *Answer:* `SeatInventory.showSchedule` has `unique = true`, so PostgreSQL rejects the second insert with a unique constraint violation (`DataIntegrityViolationException`), returning `500`.
14. **Why is `spring-boot-starter-kafka` present in `show-service/pom.xml`, and does it break startup if Kafka is down?**
    * *Answer:* It was included during project scaffolding (`start.spring.io`) though no Kafka listener or template is used. Because no `@KafkaListener` is registered and no `KafkaTemplate` call is executed, startup succeeds even without Kafka running.
15. **What happens when a booking is cancelled in `ticket-service`? Does `availableSeats` increase in `show-service`?**
    * *Answer:* No. Currently `ticket-service`'s `cancelBooking` only updates `ticketDb` and never notifies `show-service` via REST or Kafka, and `show-service` has no `release-seats` endpoint—meaning cancelled seats stay stuck in `reserved_seats`.
16. **Why does `ShowController` use `ApiResponse<T>` on all endpoints while `TicketController` returns `TicketBookingResponse` directly?**
    * *Answer:* Different team members implemented services independently (`GuestController`, `ShowController`, and `PaymentController` use `ApiResponse<T>`, whereas `TicketController` returns raw DTOs and `ErrorResponse`). In production, standardizing a shared contract/envelope is recommended.
17. **What does `ShowServiceApplicationTests.contextLoads()` verify, and what does it require to pass?**
    * *Answer:* It loads the full Spring Boot application context, which requires PostgreSQL (`localhost:5000/showDb`) to be reachable unless a test profile with H2 is added.
18. **Why does `Show` have `@Table(name = "show")` and what should you watch out for across databases?**
    * *Answer:* `SHOW` is a reserved keyword in SQL dialects like MySQL (`SHOW TABLES`) and some query tools; while PostgreSQL handles it when quoted or in non-ambiguous positions, naming the table `shows` avoids SQL keyword collisions.
