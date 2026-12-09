# CupBack Production Hardening Implementation Plan

> **For agentic workers:** Use the executing-plans skill to execute this plan one task at a time with validation after each task.

**Goal:** Make customer identity, order persistence, live updates, and PostgreSQL operations safe under production failures, then measure capacity without claiming untested concurrency.

**Architecture:** Keep PostgreSQL as the durable source of truth and retain the current Node.js, Prisma, Redis/BullMQ, and Flutter stack. Replace client-only customer identity and process-local order correctness with authenticated customer IDs, transactional database operations, provider-backed phone verification, and bounded queries. Use push for background/closed-app order notifications, REST for recovery and history, and retain persistent streams only for verified foreground use cases such as cafe operations.

**Tech Stack:** Node.js, PostgreSQL, Prisma, Redis, BullMQ, Flutter, Firebase Cloud Messaging (currently present in code but not configured in this workspace), and an SMS OTP provider selected by the owner.

## Global Constraints

- Preserve pickup-only orders, optional table number, and payment-at-cafe business rules.
- Never treat a phone number as the permanent customer identity.
- Never enable a fake or locally generated OTP in production.
- Do not apply unreviewed migrations to production or use `prisma db push`.
- Do not run load tests against production.
- Do not introduce a new infrastructure service without a measured need.
- Do not commit changes.
- Keep order creation/status/payment writes transactional and safe across multiple server instances.
- Do not add N+1 queries.

---

## Evidence from the current repository

- `server/storage/runtime-store.js` persists the live orders collection as one `runtime_records` row per order and writes changed records plus outbox events in a Prisma transaction.
- `CafeOrderRecord` exists in `server/prisma/schema.prisma`, but the configured local database has no `public.cafe_order_records` relation. The local database reports 12 `runtime_records` order rows and zero pending outbox rows.
- The customer phone lookup migration is `server/prisma/migrations/20261121100000_runtime_order_customer_lookup/migration.sql`. `npm run migrate:status` reports 11 migrations and an up-to-date schema. `_prisma_migrations` records this migration as finished, and `pg_index` reports the index valid and ready.
- `EXPLAIN (COSTS, FORMAT TEXT)` on the local database used `idx_runtime_order_customer_created` for both history and active-order lookup expressions.
- Customer login and the four-digit OTP check are currently client-side only. `verifyOtpOrPin` accepts any string of length four or more; account records are held in an in-memory map. Profile phone changes update local state directly.
- The app starts with a sample customer session. The backend has no customer registration/login/phone-verification endpoints.
- Push code uses FCM packages and Firebase Admin, but this workspace has no Android `google-services.json`, iOS `GoogleService-Info.plist`, Firebase service-account environment variable, or SMS-provider credentials.
- `getOwnerSession` accepts development role headers when the Origin is absent, and the owner/platform login handlers contain hard-coded development fallback credentials. These paths need security tests and production-safe removal or explicit local-only gating.
- The API loads the runtime snapshot into process memory. The per-process write queue and cached snapshot do not provide optimistic concurrency control across multiple Node instances.

## Task 1: Remove owner authentication bypasses

**Files:**
- Modify: `server/auth/security.js`
- Modify: `server/index.js`
- Test: `server/test/owner-session-security.test.js`

- [ ] Add failing tests that prove development role headers alone cannot create a session and that only a valid signed owner token or session cookie is accepted.
- [ ] Run `node --test test/owner-session-security.test.js` and confirm the header-only cases fail.
- [ ] Move owner session extraction into a testable helper that verifies only signed bearer/cookie tokens.
- [ ] Remove unconditional test-owner and platform-admin login fallbacks. Require seeded, active database accounts.
- [ ] Add a test proving a missing database account cannot authenticate using the former default test credentials.
- [ ] Run `node --test test/owner-session-security.test.js` and `npm test`.
- [ ] Verify owner and platform login paths still work with records created by the existing bootstrap scripts.

## Task 2: Implement customer identity and replaceable phone OTP

**Files:**
- Modify: `server/prisma/schema.prisma`
- Create: `server/prisma/migrations/<timestamp>_customer_otp_auth/migration.sql`
- Create: `server/services/customer-auth.repository.js`
- Create: `server/services/customer-auth.service.js`
- Create: `server/services/sms/sms-provider.interface.js`
- Create: `server/services/sms/mock-sms.provider.js`
- Create: `server/services/sms/sms-provider.factory.js`
- Create: `server/auth/customer-session.js`
- Modify: `server/index.js`
- Modify: `server/.env.example`
- Create: `server/docs/customer-otp.md`
- Modify: `cupback_mobile/pubspec.yaml`
- Modify: `cupback_mobile/lib/core/services/backend_service.dart`
- Modify: `cupback_mobile/lib/core/state/app_state.dart`
- Modify: `cupback_mobile/lib/core/models/user_session.dart`
- Modify: `cupback_mobile/lib/screens/auth/onboarding_screen.dart`
- Modify: `cupback_mobile/lib/screens/profile_screen.dart`
- Test: `server/test/customer-auth.service.test.js`
- Test: `server/test/sms-provider.factory.test.js`
- Test: Flutter customer authentication tests under `cupback_mobile/test/`

- [ ] Add failing tests for provider selection, production mock rejection, OTP expiry, maximum attempts, resend cooldown, one-use codes, generic registration responses, duplicate numbers, and concurrent verification.
- [ ] Implement a provider contract that accepts `{to, message, reference}` and returns a delivery result; keep OTP generation, hashing, lifecycle, and account mutation in the auth service/repository.
- [ ] Implement only `MockSmsProvider`; it simulates accepted delivery, keeps test codes in short-lived memory, never logs them, and exposes a code only through a non-production development response.
- [ ] Make provider selection explicit: local development/test defaults to mock; production rejects mock, missing provider, unknown provider, or missing provider credentials. Never fall back to mock after a real adapter error.
- [ ] Add PostgreSQL tables for OTP challenges, persistent hashed rate-limit buckets, and revocable customer sessions; add `phone_verified_at`, keep the stable user ID, and make the unused password hash nullable for OTP-only customers.
- [ ] Normalize phone input before uniqueness checks; generate six-digit OTPs using `crypto.randomInt`, store only an HMAC keyed by `OTP_HASH_SECRET`, expire after five minutes, limit attempts, enforce a sixty-second resend cooldown, and consume challenges atomically.
- [ ] Apply shared database-backed request limits by IP, phone, and account; use generic request/verification responses to limit account enumeration; never log OTPs, raw IP addresses, or full phone numbers.
- [ ] Add request/verify endpoints for sign-in/registration and authenticated phone changes. Registration creates or resolves one account only after successful OTP; phone changes preserve the user ID, require a verified destination, revoke old sessions, and issue a new session.
- [ ] Store only a one-time-issued opaque customer token hash in PostgreSQL; validate/revoke sessions server-side and store the raw token using Flutter secure storage.
- [ ] Replace the local four-digit acceptance path and direct local phone mutation with request/verify/resend flows; remove the default sample customer session; keep order and push requests tied to the authenticated customer rather than a client-supplied phone.
- [ ] Document provider-switch inputs (`SMS_PROVIDER`, API key/secret, sender ID, provider API documentation, delivery semantics, and required regional settings) without inventing vendor formats or credentials.
- [ ] Run backend tests, Flutter tests, static analysis, and validate the migration against the configured development database only.

## Task 3: Make order writes consistent across instances

**Files:**
- Modify: `server/storage/runtime-store.js`
- Modify: `server/index.js`
- Modify: `server/prisma/schema.prisma`
- Create: reviewed migration only if the selected storage design requires it
- Test: focused order persistence and concurrency tests under `server/test/`

- [ ] Add failing tests for duplicate idempotency keys, simultaneous active-order creation, and competing status transitions.
- [ ] Replace full-snapshot order mutation with atomic PostgreSQL operations keyed by customer account ID and order ID.
- [ ] Enforce one active app order per customer in PostgreSQL, not with an in-process scan or map.
- [ ] Use conditional status updates or row locks so stale writers cannot overwrite newer states.
- [ ] Preserve an auditable status/payment history and the current pickup/table-number/cashier workflow.
- [ ] Publish outbox events in the same transaction as the order change.
- [ ] Run order tests and verify no operation performs a per-order query loop.

## Task 4: Make readiness reflect PostgreSQL health

**Files:**
- Modify: `server/index.js`
- Modify: `server/services/http-response.service.js`
- Test: `server/test/readiness.test.js`

- [ ] Add tests for liveness returning success while PostgreSQL is unavailable and readiness returning 503.
- [ ] Make PostgreSQL startup failure leave the service unready rather than loading seed or stale JSON state.
- [ ] Keep `/api/health` backward-compatible as liveness and add `/api/health/ready` with a bounded database check.
- [ ] Reject data-serving and write endpoints while storage is unavailable; return explicit 503 responses.
- [ ] Verify recovery does not serve a stale process snapshot.
- [ ] Run backend tests and syntax checks.

## Task 5: Use push for background status changes and minimize persistent mobile connections

**Files:**
- Modify: `server/services/push-notification.service.js`
- Modify: `server/jobs/worker.js`
- Modify: `server/index.js`
- Modify: `cupback_mobile/lib/core/services/push_notification_service.dart`
- Modify: `cupback_mobile/lib/core/services/backend_service.dart`
- Modify: `cupback_mobile/lib/core/state/app_state.dart`
- Test: push and live-event tests in `server/test/` and `cupback_mobile/test/`

- [ ] Trace every SSE consumer and add tests for order-status updates, cafe incoming orders, reconnect recovery, and terminal order cleanup.
- [ ] Tie push devices to authenticated account IDs and revoke/disable tokens on logout, account change, and invalid FCM responses.
- [ ] Configure and validate FCM only after native project configuration and server credentials are supplied.
- [ ] Send FCM for order status transitions through the existing outbox/worker; keep notification payloads minimal and fetch authoritative state through REST.
- [ ] Keep customer SSE only if measured foreground tracking needs justify it; never require it for background or closed-app delivery.
- [ ] Ensure opening/resuming the app performs a bounded REST sync and that push receipt refreshes the matching order without fetching unrelated collections.
- [ ] Run backend and Flutter tests.

## Task 6: Capacity investigation and controlled load testing

**Files:**
- Create: `server/scripts/load-test.js` using Node.js built-in HTTP tools, or use an already-installed load tool
- Create: reproducible test instructions under `server/docs/`
- Modify: performance-sensitive code only after measurements show a bottleneck

- [ ] Record local hardware, database size, pool settings, Redis availability, and test environment; do not copy production secrets into a load tool.
- [ ] Define browsing, cafe-detail, menu, authentication, and order-status traffic mixes for 1k, 5k, 10k, and 30k virtual users.
- [ ] Test only against a controlled non-production database and API.
- [ ] Capture RPS, P50/P95/P99, errors, Node CPU/RAM/event-loop lag, PostgreSQL connection/query stats, Redis latency/memory, queue backlog, and persistent connections.
- [ ] Increase concurrency gradually and stop automatically on configured error/latency/resource thresholds.
- [ ] Report measured limits and extrapolation assumptions; do not claim 30k support without successful evidence.

## Task 7: Validate portal and startup request costs

**Files:**
- Inspect and modify only the relevant route-loading components in `cafe_owner_web/src/`
- Modify Flutter startup/detail request coordination only where measurements show duplicate requests
- Test: existing web build and Flutter tests

- [ ] Measure initial bundle and API request counts before changes.
- [ ] Lazy-load noncritical portal routes and prevent locale changes from refetching unchanged cafe data.
- [ ] Coalesce identical in-flight Flutter requests and retain bounded reconnect jitter.
- [ ] Run the portal production build and Flutter tests; compare bundle and request counts.
