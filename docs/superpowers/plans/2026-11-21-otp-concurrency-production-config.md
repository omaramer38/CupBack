# OTP Concurrency and Production Configuration Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Serialize OTP cooldown decisions across backend instances and reject missing, ambiguous, or insecure production configuration.

**Architecture:** Keep OTP challenge creation and rate-limit accounting in the existing PostgreSQL transaction. Acquire a PostgreSQL transaction-scoped advisory lock keyed by OTP purpose and HMAC phone hash before checking cooldown; retain owner-specific superseding behavior. Validate environment values with a pure centralized validator before API or worker startup, keeping local defaults development/test-only and the SMS provider abstraction unchanged.

**Tech Stack:** Node.js ESM, PostgreSQL, Prisma, PostgreSQL advisory transaction locks, Node.js built-in test runner.

## Global Constraints

- “Do not rely on an in-memory JavaScript mutex.”
- “Do not run prisma db push.”
- “Do not reset the database.”
- “Do not fabricate migration history.”
- “Do not apply pending migrations automatically.”
- “Do not perform destructive database changes.”
- “Do not change Flutter UI.”
- “Do not change customer order tracking.”
- “Do not change FCM behavior.”
- “Do not change SSE architecture.”
- “Do not add a real SMS provider.”
- “Do not commit or push changes.”
- Never log or expose secret values or production OTP codes.

---

### Task 1: Serialize OTP request cooldowns

**Files:**
- Modify: `server/services/customer-auth.repository.js`
- Modify: `server/test/customer-auth.repository.integration.test.js`

**Interfaces:**
- Consume existing `lockResources(tx, resources)`, which takes sorted PostgreSQL transaction advisory locks.
- Preserve `reserveOtpChallenge(challenge)` result shapes and existing rate-limit/superseding behavior.

- [x] **Step 1: Add a failing PostgreSQL concurrency test** that creates two independent Prisma clients and customer-auth services, then concurrently requests a phone-change OTP for the same canonical destination and purpose from two distinct customer accounts. Assert exactly one request succeeds and exactly one SMS is accepted.
- [x] **Step 2: Run the opt-in integration test** with `RUN_CUSTOMER_AUTH_DB_TESTS=true`; verify the test fails because the second request is currently scoped to its own `customerId`.
- [x] **Step 3: Add a lock resource** before OTP request rate-limit and cooldown work:

```js
await lockResources(tx, [`otp-request:${challenge.purpose}:${challenge.phoneHash}`]);
```

- [x] **Step 4: Make the recent-challenge query use canonical `phoneNumber` and `purpose` only.** Keep `customerId` filtering on challenge supersession so one customer's request never invalidates another customer's challenge.
- [x] **Step 5: Re-run the concurrency test** and verify only one provider invocation succeeds.
- [x] **Step 6: Add integration coverage** for simultaneous requests from separate instances, separate purposes for the same phone, different phones, provider failure, failed transaction before send, and retry after cooldown expiry.

### Task 2: Validate server environment configuration

**Files:**
- Create: `server/config/environment.js`
- Create: `server/test/environment-config.test.js`
- Modify: `server/index.js`
- Modify: `server/jobs/worker.js`
- Modify: `server/jobs/queue.js`
- Modify: `server/storage/catalog-cache.js`

**Interfaces:**
- Produce `validateEnvironment(env, { requireSmsProvider })`, a pure function that returns validated configuration or throws a secret-safe error.
- Preserve the current local Redis URL only for explicit `development` or `test`; production callers require `REDIS_URL`.

- [x] **Step 1: Add failing validator tests** for valid development, test, and production environments; missing/unknown `NODE_ENV`; missing and weak `AUTH_TOKEN_SECRET` or `OTP_HASH_SECRET`; identical secrets; production mock SMS; missing production SMS provider; invalid storage driver; production JSON storage; missing production database/Redis URLs; invalid URL schemes; and missing production `ALLOWED_ORIGINS`.
- [x] **Step 2: Run the validator tests** and confirm they fail because the centralized validator does not yet exist.
- [x] **Step 3: Implement validation** for only supported environments (`development`, `test`, `production`), secret minimum 32 UTF-8 bytes and distinctness, explicit production SMS configuration, production PostgreSQL storage, valid PostgreSQL/Redis URL schemes, and required production origins. Do not include secret values in thrown errors.
- [x] **Step 4: Wire validation before API service construction** in `server/index.js`; pass `OTP_HASH_SECRET` directly instead of falling back to `AUTH_TOKEN_SECRET`.
- [x] **Step 5: Ensure production configuration or PostgreSQL initialization errors cannot start the JSON fallback listener.** Keep fallback behavior development/test-only.
- [x] **Step 6: Validate worker startup and make Redis local defaults unavailable outside development/test.**
- [x] **Step 7: Run focused validator, SMS-provider, and startup syntax tests.**

### Task 3: Document safe production setup

**Files:**
- Create: `server/.env.production.example`
- Modify: `server/docs/customer-otp.md`
- Modify: `server/.env.example`

- [x] **Step 1: Add a production template** containing only variable names and safe placeholders for `NODE_ENV`, `STORAGE_DRIVER`, `DATABASE_URL`, `REDIS_URL`, `PORT`, `ALLOWED_ORIGINS`, `AUTH_TOKEN_SECRET`, `OTP_HASH_SECRET`, and `SMS_PROVIDER`. Do not include real credentials or defaults.
- [x] **Step 2: Document** exact environment names, development/test-only mock behavior, distinct 32-byte-minimum secrets, and the fact that production OTP remains unavailable until a real adapter is registered.
- [x] **Step 3: Confirm** the local development example continues to use only development-safe defaults and blank secret placeholders.

### Task 4: Verify complete OTP behavior

**Files:**
- Test: `server/test/customer-auth.service.test.js`
- Test: `server/test/customer-auth.repository.integration.test.js`
- Test: `server/test/environment-config.test.js`
- Test: `server/test/sms-provider.factory.test.js`

- [x] **Step 1: Run focused OTP service and provider tests** and confirm existing one-time verification, purpose binding, secret handling, and provider-failure behavior remain intact.
- [x] **Step 2: Run the full backend suite** and report every skipped test explicitly.
- [x] **Step 3: Run PostgreSQL integration tests only when the opt-in database environment is available;** do not apply migrations or alter schema.
- [x] **Step 4: Run `node --check` on changed server files and inspect the final diff for unrelated changes.**
- [x] **Step 5: Report** concurrency behavior, configuration rules, test outcomes, skipped tests, migration status, and residual provider-delivery limitations.
