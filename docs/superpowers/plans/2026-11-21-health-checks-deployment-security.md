# Health Checks and Deployment Security Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Distinguish process liveness from dependency readiness, prevent unsafe startup and shutdown behavior, and restrict local infrastructure defaults to development use.

**Architecture:** Add testable health and lifecycle helpers, expose liveness and readiness endpoints, and gate API/worker startup on bounded PostgreSQL checks while requiring Redis for the worker. API readiness requires PostgreSQL; Redis is checked but reported as degraded rather than blocking readiness under the documented single-API topology. Tighten production default-credential validation and explicitly scope the Compose stack to local development.

**Tech Stack:** Node.js 22 ESM, Node.js built-in test runner, Prisma, PostgreSQL, ioredis, BullMQ, Docker Compose.

## Global Constraints

- “Do not run `prisma db push`.”
- “Do not reset the database.”
- “Do not fabricate or silently modify migration history.”
- “Do not apply pending migrations automatically.”
- “Do not perform destructive database changes.”
- “Preserve unrelated existing worktree changes and deletions.”
- “Do not commit or push changes.”
- Do not add a production deployment topology or new infrastructure.
- Do not return credentials, URLs, hostnames, stack traces, or diagnostic errors from health endpoints.
- Do not use PostgreSQL failure as a reason to silently switch from configured PostgreSQL storage to JSON.
- Redis remains a documented single-API deployment degradation; Redis is mandatory for the standalone worker.

---

### Task 1: Add liveness and dependency readiness checks

**Files:**
- Create: `server/services/health.service.js`
- Create: `server/test/health.service.test.js`
- Modify: `server/index.js`
- Modify: `server/storage/catalog-cache.js`
- Modify: `README.md`

**Interfaces:**
- `createHealthService({ checkPostgres, checkRedis, timeoutMs, logger })` returns `live()` and `readiness()`.
- `live()` returns HTTP status 200 and a body containing only process liveness.
- `readiness()` returns `{ statusCode, body }`; PostgreSQL failure yields 503, Redis failure yields a safe degraded status while PostgreSQL is healthy.
- `pingCatalogRedis()` performs a real `PING` using the existing Redis client and surfaces failure to the health service.
- `/api/health/live` is liveness; `/api/health/ready` and legacy `/api/health` are readiness aliases.

- [x] **Step 1: Write health tests first.** Cover liveness independent of dependency failures, readiness with both dependencies available, PostgreSQL failure returning 503, Redis failure remaining ready but degraded under the single-API policy, bounded timeouts, concurrent probe coalescing, and responses excluding injected credential/host/stack details.
- [x] **Step 2: Run `node --test test/health.service.test.js` and confirm the new module/API is missing.**
- [x] **Step 3: Implement the injectable health service** with a bounded `Promise.race` check for each dependency. Log diagnostic errors server-side; return only `ok`, `unavailable`, or `degraded` status labels.
- [x] **Step 4: Add `pingCatalogRedis()`** that reuses the catalog/rate-limit Redis client, waits for connection with the existing bounded connection behavior, then issues `PING`.
- [x] **Step 5: Route `/api/health/live`, `/api/health/ready`, and `/api/health` through the service** using `prisma.$queryRawUnsafe('SELECT 1')` for PostgreSQL and `pingCatalogRedis()` for Redis.
- [x] **Step 6: Run health tests and document** endpoint paths, response semantics, PostgreSQL criticality, Redis degradation, FCM optionality, and the single-API limitation in `README.md`.

### Task 2: Bound startup and make shutdown reliable

**Files:**
- Create: `server/services/lifecycle.service.js`
- Create: `server/test/lifecycle.service.test.js`
- Modify: `server/index.js`
- Modify: `server/storage/runtime-store.js`
- Modify: `server/jobs/worker.js`
- Modify: `server/jobs/event-subscriber.js`
- Create: `server/test/startup.test.js`

**Interfaces:**
- `withTimeout(operation, timeoutMs, label)` rejects with a safe timeout error if the operation does not settle within the bound.
- `createShutdownCoordinator({ steps, timeoutMs, onError, onTimeout })` returns one idempotent shutdown function and reports each failed cleanup step.
- API startup must complete bounded PostgreSQL connect/query and state loading before `server.listen`.
- Worker startup must complete bounded PostgreSQL and Redis checks before starting the outbox loop or accepting BullMQ jobs.

- [x] **Step 1: Add lifecycle tests first.** Verify timeout rejection, each shutdown step running once when shutdown is signaled repeatedly, cleanup errors being reported without skipping remaining cleanup, and a stuck cleanup triggering the deadline handler.
- [x] **Step 2: Run `node --test test/lifecycle.service.test.js` and confirm the lifecycle helper is missing.**
- [x] **Step 3: Implement the timeout and idempotent shutdown coordinator** with a single overall deadline and no hidden success result after cleanup errors.
- [x] **Step 4: Change API startup** to bound Prisma connection, a `SELECT 1`, and runtime-state loading before listening; keep explicit JSON mode available, but fail startup instead of falling back to JSON when configured PostgreSQL is unavailable or uninitialized.
- [x] **Step 5: Change worker startup** to validate configuration, bound PostgreSQL and Redis connectivity, and only then construct/start BullMQ worker and outbox dispatch.
- [x] **Step 6: Change API shutdown** to stop accepting requests, end active SSE responses, then close the Redis subscriber, catalog Redis client, and Prisma through the coordinator.
- [x] **Step 7: Change worker shutdown** to stop dispatch, close worker/queue/Redis/Prisma, preserve a nonzero exit status on cleanup failure, and use the same shutdown deadline.
- [x] **Step 8: Run lifecycle tests, backend syntax checks, and existing backend tests.**

### Task 3: Reject production defaults and scope Compose to development

**Files:**
- Modify: `server/config/environment.js`
- Modify: `server/test/environment-config.test.js`
- Modify: `docker-compose.yml`
- Modify: `README.md`

**Interfaces:**
- `validateEnvironment()` rejects known development passwords in production PostgreSQL and Redis URLs regardless of hostname, without including credentials in errors.
- Compose services are available under the explicit `development` profile; PostgreSQL and PgAdmin host ports bind to loopback.
- No production API/worker Compose service or topology is added.

- [x] **Step 1: Add failing production-config tests** showing remote PostgreSQL and Redis URLs containing the known Compose passwords are rejected while unique remote credentials remain valid.
- [x] **Step 2: Run `node --test test/environment-config.test.js` and confirm those remote-default cases currently pass validation.**
- [x] **Step 3: Reject the known development passwords** after parsing each production connection URL; never include parsed values in validation errors.
- [x] **Step 4: Mark PostgreSQL, Redis, and PgAdmin Compose services as development-profile services;** bind PostgreSQL and PgAdmin to `127.0.0.1`, parameterize PgAdmin credentials with a development-only default, and preserve `docker compose up -d postgres redis` for local workflow.
- [x] **Step 5: Update README deployment guidance** to state Compose is local-only, use secret-managed unique production credentials, and production topology remains unspecified beyond the current single-API compatibility constraint.
- [x] **Step 6: Run configuration tests, `docker compose config --quiet`, and verify explicitly targeted development services remain listed without starting containers.**

### Task 4: Final verification and safety report

**Files:**
- Test: `server/test/health.service.test.js`
- Test: `server/test/lifecycle.service.test.js`
- Test: `server/test/startup.test.js`
- Test: `server/test/environment-config.test.js`
- Test: full `server/test/*.test.js`

- [x] **Step 1: Run focused health, lifecycle, and environment tests.**
- [x] **Step 2: Run the full backend suite, enabling PostgreSQL integration tests only if the existing opt-in database environment is available; report skipped tests separately.**
- [x] **Step 3: Run `node --check` on every modified JavaScript file and `docker compose config --quiet`; do not start containers or run migrations.**
- [x] **Step 4: Inspect only task-related changes and report the readiness policy, startup/shutdown behavior, Compose findings, verification results, migration status, deployment uncertainty, and staging blockers.**
