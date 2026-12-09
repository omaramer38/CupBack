# API Security and Scale Implementation Plan

> **For agentic workers:** Inline execution is authorized by the user. Complete each task in order and preserve unrelated workspace changes.

**Goal:** Secure cafe-owner operations, validate customer orders on the server, reduce unnecessary catalog/event work, and make the current single-instance storage limitations explicit.

**Architecture:** Add database-backed cafe-owner accounts and short-lived signed sessions. Use an HttpOnly same-site cookie for the web portal and an in-memory bearer token for the cafe-owner mobile flow; public customer endpoints expose allowlisted catalog data only. Validate orders against server menu data, make IDs idempotent, scope private events, serialize current-store writes, and fetch a cafe menu only when that cafe is opened.

**Tech Stack:** Node.js HTTP server, Prisma 5/PostgreSQL, React/Vite, Flutter/Dart.

## Global Constraints

- Do not put authentication secrets in the web bundle or mobile application.
- Preserve PostgreSQL data and the existing runtime-record migration; add only non-destructive migrations.
- Keep customer catalog reads public but omit owner, cost, order, and customer data.
- Require cafe-scoped owner authorization for all management reads and writes.
- Do not claim a user-capacity number without VPS specifications and a measured load profile.
- Do not add or run tests; run static syntax, analyzer, and production-build checks only.

---

### Task 1: Owner account storage and session primitives

**Files:**
- Modify: `server/prisma/schema.prisma`
- Create: `server/prisma/migrations/20261115100000_cafe_owner_accounts/migration.sql`
- Create: `server/auth/security.js`
- Create: `server/scripts/bootstrap-owner.js`
- Modify: `server/package.json`
- Modify: `server/.env.example`

- [x] Add a `CafeOwnerAccount` model with unique normalized phone, display name, cafe ID, scrypt password hash, active flag, and timestamps.
- [x] Add a CLI bootstrap command that requires `OWNER_PHONE`, `OWNER_PASSWORD`, `OWNER_NAME`, and `OWNER_CAFE_ID`; reject passwords under 12 characters and never seed a default credential.
- [x] Add password verification using `crypto.scrypt` and constant-time comparison.
- [x] Add HMAC-signed sessions with cafe ID, role, issued-at, and expiry; require a random `AUTH_TOKEN_SECRET` of at least 32 bytes.
- [x] Add strict cookie parsing and bearer-token extraction helpers.

### Task 2: Protect management APIs and partition realtime events

**Files:**
- Modify: `server/index.js`
- Modify: `server/storage/runtime-store.js`

- [x] Add login, session, and logout endpoints with per-IP and per-account login throttles.
- [x] Require owner authentication and matching cafe ID for branding, status, menu writes, stock, orders, offers, customers, and stamps.
- [x] Require same-origin requests for browser mutations and configure an explicit CORS origin allowlist with credentials.
- [x] Return public cafe/product projections without owner contacts, cost, order, or customer fields; move the full dashboard payload to authenticated owner routes.
- [x] Split public cafe-change events from owner-only operational events, scope owner events by cafe, send heartbeats, and stop broadcasting generic duplicate sync frames.
- [x] Serialize `saveDb` operations within the process and reject oversized/malformed payloads with client errors.

### Task 3: Integrate owner authentication in web and mobile

**Files:**
- Create: `cafe_owner_web/src/components/OwnerLogin.jsx`
- Modify: `cafe_owner_web/src/App.jsx`
- Modify: `cafe_owner_web/src/utils/api.js`
- Modify: `cupback_mobile/lib/core/services/backend_service.dart`
- Modify: `cupback_mobile/lib/core/state/app_state.dart`
- Modify: `cupback_mobile/lib/screens/auth/onboarding_screen.dart`
- Modify: `cupback_mobile/lib/core/models/user_session.dart`

- [x] Gate the web dashboard until a valid session is loaded; use the HttpOnly cookie and provide login/logout actions.
- [x] Attach credentials to web API and SSE calls; show API errors instead of silently updating owner state when a write fails.
- [x] Add a cafe-owner login mode to the Flutter onboarding flow; remove name/phone inference and the fixed `1234` PIN path.
- [x] Keep the mobile owner bearer token in memory only, attach it only to owner requests, and clear it on logout.
- [x] Bind each owner dashboard to the cafe ID returned by the authenticated account rather than hard-coded `cafe_1`.

### Task 4: Validate and make customer orders idempotent

**Files:**
- Modify: `server/index.js`
- Modify: `cupback_mobile/lib/core/models/order_model.dart`
- Modify: `cupback_mobile/lib/core/state/app_state.dart`
- Modify: `cupback_mobile/lib/core/services/backend_service.dart`

- [x] Validate order shape, quantities, product availability, selected sizes, milk, sugar, and extras against the current cafe menu.
- [x] Calculate unit prices and totals on the server; reject forged prices and unsupported discounts.
- [x] Generate server-side UUID order IDs and accept a separate idempotency key so network retries cannot duplicate orders.
- [x] Return a clear pending/failed result to the customer flow and retain the cart if the server rejects or cannot save the order.
- [x] Rate-limit public order creation and bound notes, item count, and request-body size.

### Task 5: Reduce catalog payloads and document remaining scale boundary

**Files:**
- Modify: `server/index.js`
- Modify: `cupback_mobile/lib/core/services/backend_service.dart`
- Modify: `cupback_mobile/lib/core/state/app_state.dart`
- Modify: `cupback_mobile/lib/screens/cafe_details_screen.dart`
- Modify: `cafe_owner_web/src/App.jsx`
- Modify: `README.md`

- [x] Keep the initial cafe list to public summary data; fetch one cafe's public menu/details when the customer opens that cafe and deduplicate concurrent loads.
- [x] Refresh cafe data after SSE reconnect and refresh private order details only through authenticated owner routes.
- [x] Remove unimplemented Redis/BullMQ and 200k-capacity claims from project documentation; document that runtime-record persistence remains a single-API-instance compatibility layer and is not yet horizontally scalable.
- [x] Record the exact request pattern and a reproducible load-test profile to run after the user supplies VPS CPU, RAM, storage, and target peak concurrency; do not invent capacity numbers.

### Static verification

- [x] Run `node --check server/index.js` and `node --check server/auth/security.js`.
- [ ] Dart analysis could not be completed; `flutter analyze --no-pub` stalled without producing output.
- [x] Run `npm --prefix cafe_owner_web run build`.
- [ ] `git diff --check` reports existing trailing whitespace in `cafe_owner_web/src/utils/exporters.js`; no database reset/drop command was run.
- [x] The additive migration was applied to the healthy local PostgreSQL container. Prisma client generation is still blocked by a Windows `EPERM` rename of the query-engine DLL; the owner-account API and bootstrap use parameterized raw SQL until regeneration is available.
