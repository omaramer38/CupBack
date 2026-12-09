# Stage 1 Customer Authentication and Security Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`-app` style) syntax for tracking.

**Goal:** Secure every customer-owned operation with a verified customer bearer session and stable customer ID while preserving guest/POS and owner/admin workflows.

**Architecture:** Keep the Node.js modular HTTP server, PostgreSQL, Prisma, Redis, BullMQ, and Flutter architecture. Add customer bearer authentication to customer routes, canonicalize phone numbers before account lookup, bind push devices to customer accounts, and use the current active-order JSONB model for a compatibility period. No normalized order rewrite belongs in Stage 1.

**Tech Stack:** Node.js ES modules, PostgreSQL 16, Prisma 5, Flutter/Dart, `flutter_secure_storage`, Redis, Firebase FCM.

## Global Constraints

- No real SMS provider adapter may be introduced.
- Preserve the existing `MockSmsProvider` for development/test only.
- Preserve POS and legacy guest-order compatibility; do not remove them blindly.
- No destructive database operation or production migration may run.
- Existing runtime JSONB order records must remain readable.
- Customer phone numbers are contact data, never authorization credentials.
- All customer mutations and reads must resolve a stable account ID from the bearer session.
- TDD is required for every changed behavior.
- Do not claim 30,000-user support.

---

### Task 1: Add failing tests for customer identity and owner route isolation

**Files:**
- Modify: `server/test/owner-session-security.test.js`
- Create: `server/test/customer-session-security.test.js`
- Create: `server/test/customer-route-auth.test.js`
- Modify: `cupback_mobile/test/widget_test.dart`

**Interfaces:**
- Consumes: `getCustomerFromRequest(req, customerAuthService)`.
- Produces: one authenticated customer object for protected routes.

- [ ] **Step 1: Write server tests proving a missing or invalid bearer token is rejected.**

```javascript
test('customer bearer session is required for active/history/confirm/review/push/SSE routes', () => {
  assert.equal(await authenticateCustomerRequest({}, authService), null);
});
```

- [ ] **Step 2: Write tests proving a customer cannot submit or read another customer's order.**

- [ ] **Step 3: Write a Flutter test proving protected customer HTTP calls include the stored bearer token.**

- [ ] **Step 4: Run targeted tests and verify that they fail for the missing behavior.**

Run:

```powershell
Set-Location D:\Desktop\CupBack\server
node --test test/customer-session-security.test.js test/customer-route-auth.test.js test/owner-session-security.test.js
Set-Location D:\Desktop\CupBack\cupback_mobile
flutter test test/widget_test.dart
```

Expected: missing authentication helper behavior or route behavior fails before implementation.

### Task 2: Implement customer route authentication helper

**Files:**
- Modify: `server/auth/customer-session.js`
- Modify: `server/index.js`
- Modify: `cupback_mobile/lib/core/services/backend_service.dart`

**Interfaces:**
- Consumes: `Authorization: Bearer <customer-session-token>`.
- Produces: `{ id, phoneNumber, fullName, phoneVerifiedAt, status }`.

- [ ] **Step 1: Centralize a strict bearer parser and customer lookup helper in `customer-session.js`.**

- [ ] **Step 2: Extend `_attachCustomerToken()` so protected routes receive the bearer token.**

Protected paths include:
- `/orders`
- `/orders/history`
- `/orders/active`
- `/orders/{id}/confirm`
- `/cafes/{cafeId}/reviews`
- `/push/devices`
- `/events`
- profile operations, if they exist

Exempt explicitly:
- public café catalog
- public reviews `GET`
- public review `POST`, but only after customer session and order ownership verification
- owner/admin routes
- POS owner routes

- [ ] **Step 3: Replace supplied phone identity checks with authenticated customer ID plus ownership checks.**

- [ ] **Step 4: Return `401` for missing/expired/revoked sessions and `403` for valid sessions accessing another customer's resource.**

- [ ] **Step 5: Run targeted tests and pass.**

### Task 3: Secure order creation and customer order reads

**Files:**
- Modify: `server/index.js`
- Modify: `server/services/customer-order-read.service.js`
- Modify: `server/services/live-event-access.service.js`
- Modify: `cupback_mobile/lib/core/services/backend_service.dart`
- Modify: `cupback_mobile/lib/core/state/app_state.dart`

**Interfaces:**
- Consumes: authenticated customer account ID and canonical phone.
- Produces: app order records with server-derived customer identity.

- [ ] **Step 1: Add tests for order creation with an authenticated customer and for a missing session.**

- [ ] **Step 2: For non-POS app orders, require an authenticated customer session.**

- [ ] **Step 3: Ignore client-supplied customer identity in app orders and set server-derived customer name/phone/account ID.**

Compatibility strategy:
- Keep POS orders owner-authenticated and optional table-number/customer phone behavior.
- Keep legacy guest orders readable but do not allow a guest request to claim or mutate them as customer-owned.
- A legacy order may be claimed only through an explicitly reviewed migration/claim process in a later stage.

- [ ] **Step 4: Replace history and active-order query parameters with customer account ID/session lookup.**

- [ ] **Step 5: Update Flutter `placeOrder()`, `syncCustomerActiveOrder()`, and history calls to send no customer identity proof and rely on the bearer token.**

- [ ] **Step 6: Run server and Flutter tests.**

### Task 4: Secure confirmation and reviews

**Files:**
- Modify: `server/index.js`
- Modify: `server/services/cafe-reviews.service.js`
- Modify: `cupback_mobile/lib/core/services/backend_service.dart`
- Modify: `cupback_mobile/lib/core/state/app_state.dart`

**Interfaces:**
- Confirms an order only when the authenticated customer owns it or a valid owner session owns the café.
- Review inserts use the authenticated customer's stable account and name.

- [ ] **Step 1: Add failing tests for cross-account confirmation and review submission.**

- [ ] **Step 2: Require customer bearer authentication for customer confirmation.**

- [ ] **Step 3: Remove `body.phone` as confirmation identity; use the server-resolved customer.**

- [ ] **Step 4: Verify review order ownership before validating rating/comment.**

- [ ] **Step 5: Store the stable customer ID in review data in addition to existing compatibility phone fields only if the database migration is prepared.**

- [ ] **Step 6: Update Flutter confirmation and review calls to send no identity proof.**

### Task 5: Canonical Egyptian phone normalization

**Files:**
- Modify: `server/auth/security.js`
- Modify: `server/services/customer-auth.service.js`
- Modify: `server/services/customer-auth.repository.js`
- Modify: `server/prisma/schema.prisma`
- Create migration under `server/prisma/migrations/<next-stage-1-migration>/migration.sql`
- Modify: `server/test/customer-auth.service.test.js`
- Create: `server/test/phone-normalization.test.js`

**Interfaces:**
- `normalizeCustomerPhone(value)` returns a canonical identity or `null`.
- Canonical Egyptian local/international representations resolve to `2010...`.

Canonical examples:
- `01012345678` → `201012345678`
- `+201012345678` → `201012345678`
- `201012345678` → `201012345678`
- `00201012345678` → `201012345678`

- [ ] **Step 1: Add unit tests for valid, invalid, equivalent, and duplicate phone formats.**

- [ ] **Step 2: Implement canonical normalization in a shared server helper and use it in OTP and customer account lookup.**

- [ ] **Step 3: Inspect existing customer records before migration planning.**

Potential collision report must include:
- duplicate equivalent raw formats
- existing account IDs
- existing OTP challenges
- existing push devices
- existing runtime orders containing the same number

- [ ] **Step 4: Prepare, but do not execute, an additive migration.**

The migration plan must:
- add canonical fields only
- report collisions
- stop safely on unresolved collisions
- preserve original phone values
- add a unique canonical-phone constraint only after collision cleanup/merge decisions
- include rollback instructions

- [ ] **Step 5: Run phone and OTP tests.**

### Task 6: Bind push devices to authenticated accounts

**Files:**
- Modify: `server/prisma/schema.prisma`
- Create migration under `server/prisma/migrations/<next-stage-1-migration>/migration.sql`
- Modify: `server/index.js`
- Modify: `server/services/push-notification.service.js`
- Modify: `cupback_mobile/lib/core/services/push_notification_service.dart`
- Modify: `cupback_mobile/lib/core/services/backend_service.dart`
- Modify: `server/test/push-notification.test.js`
- Create: `server/test/push-device-ownership.test.js`

**Interfaces:**
- Push device table stores `customer_id`.
- Registration requires customer bearer session.
- Logout unlinks or disables only the current device token.

- [ ] **Step 1: Add failing tests for registration by one customer and attempted cross-account token reuse.**

- [ ] **Step 2: Prepare an additive migration that adds nullable `customer_id`, preserves `customer_phone`, and backfills only without merging ambiguous legacy rows.**

- [ ] **Step 3: Register push devices using the authenticated customer ID and reject missing/revoked sessions.**

- [ ] **Step 4: Update FCM queries to filter by `customer_id`, not phone suffix.**

- [ ] **Step 5: On logout, disable/remove the current app's device ID association while not deleting a shared token assigned to another account.**

- [ ] **Step 6: Update Flutter push registration to stop passing the phone number.**

- [ ] **Step 7: Keep invalid-token and not-found-token disable behavior in `sendOrderPushNotifications()`.**

- [ ] **Step 8: Run push and Flutter tests.**

### Task 7: Authenticate customer SSE

**Files:**
- Modify: `server/index.js`
- Modify: `server/services/live-event-access.service.js`
- Modify: `cupback_mobile/lib/core/services/backend_service.dart`
- Modify: `server/test/live-event-access.test.js`
- Modify: `cupback_mobile/test/live_event_connection_policy_test.dart`

**Interfaces:**
- `/api/events` receives customer bearer session.
- Event context includes stable account ID plus active order ID.
- Owner `/api/events` behavior remains unchanged.

- [ ] **Step 1: Add failing tests for missing customer bearer token and mismatched account/order ownership.**

- [ ] **Step 2: Replace `X-Customer-Phone` and raw query phone authorization with `getCustomerFromRequest()`.**

- [ ] **Step 3: Resolve the active order and verify it belongs to the authenticated account in the compatibility JSONB model.**

- [ ] **Step 4: Update Flutter SSE request to send the customer bearer token and not `X-Customer-Phone`.**

- [ ] **Step 5: Preserve owner SSE bearer/cookie behavior.**

- [ ] **Step 6: Run live-event and Flutter tests.**

### Task 8: Fix OTP concurrent reservation and environment fail-safe behavior

**Files:**
- Modify: `server/services/customer-auth.repository.js`
- Modify: `server/services/customer-auth.service.js`
- Modify: `server/services/sms/sms-provider.factory.js`
- Modify: `server/index.js`
- Modify: `server/test/customer-auth.service.test.js`
- Modify: `server/test/customer-auth.repository.integration.test.js`
- Modify: `server/test/sms-provider.factory.test.js`

**Interfaces:**
- OTP reservation and supersession are serialized for the canonical phone/account.
- Mock cannot be selected for `staging`, unset, unknown, or production environments.

- [ ] **Step 1: Add failing concurrency tests for simultaneous OTP requests and canonical-phone duplicates.**

- [ ] **Step 2: Add PostgreSQL advisory locks around OTP reservation/cooldown/supersession for phone/account resources.**

- [ ] **Step 3: Canonicalize phones before challenge reservation and account uniqueness checks.**

- [ ] **Step 4: Ensure provider factory startup fails when environment/provider configuration is ambiguous.**

- [ ] **Step 5: Verify a real-provider failure is returned as `sms_delivery_failed`, never replaced with mock.**

- [ ] **Step 6: Run unit, provider, and PostgreSQL integration tests.**

### Task 9: Add database and Redis readiness checks

**Files:**
- Modify: `server/index.js`
- Modify: `server/storage/catalog-cache.js`
- Modify: `server/auth/security.js`
- Modify: `docker-compose.yml`
- Modify: `server/.env.example`
- Create: `server/test/health-readiness.test.js`

**Interfaces:**
- `GET /api/health/live` returns process liveness only.
- `GET /api/health/ready` verifies PostgreSQL and the dependencies required for safe operation.

- [ ] **Step 1: Add failing tests for liveness and readiness responses.**

- [ ] **Step 2: Keep `/api/health` backward-compatible while making it readiness-aware or add explicit `/live` and `/ready` routes.**

- [ ] **Step 3: Execute `SELECT 1` using Prisma as the PostgreSQL check.**

- [ ] **Step 4: Issue a Redis `PING` and classify cache as degraded or auth/rate-limit operations as fail-closed.**

- [ ] **Step 5: Require explicit secure Compose/production credentials instead of fallback passwords.**

- [ ] **Step 6: Keep `.env.example` usable for local development with values clearly marked local-only.**

- [ ] **Step 7: Run health and security tests.**

### Task 10: Stage 1 acceptance verification

**Files:**
- Run existing relevant server tests.
- Run all Flutter tests.
- Build the Android debug app.
- Add no migration unless a reviewed migration plan is later approved for execution.

- [ ] **Step 1: Run server tests.**

```powershell
Set-Location D:\Desktop\CupBack\server
npm test
$env:RUN_CUSTOMER_AUTH_DB_TESTS="true"
node --test test/customer-auth.repository.integration.test.js
Remove-Item Env:RUN_CUSTOMER_AUTH_DB_TESTS
npx prisma validate
npx prisma migrate status
```

- [ ] **Step 2: Run Flutter tests and analysis.**

```powershell
Set-Location D:\Desktop\CupBack\cupback_mobile
flutter test
dart analyze lib test
flutter build apk --debug
```

- [ ] **Step 3: Verify owner/admin login and POS workflows manually or with existing HTTP verification scripts.**

- [ ] **Step 4: Review all changed files for:
  - bearer-token handling
  - no phone-only customer authorization
  - no OTP or session token logging
  - no real-provider fallback
  - no migration execution

- [ ] **Step 5: Prepare a Stage 1 completion report with exact changed files, tests, migration plan, known risks, and remaining work.**

