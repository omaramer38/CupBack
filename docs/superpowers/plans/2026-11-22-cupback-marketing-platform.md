# CupBack Marketing Notifications Implementation Plan

> **For agentic workers:** Execute the approved phases task-by-task in this session. Each task is test-first and preserves unrelated working-tree edits.

**Goal:** Implement the marketing consent/policy foundation, admin campaign planning, isolated marketing delivery and client-side nearby offers described by `docs/architecture/cupback-marketing-notification-platform-architecture.md`.

**Architecture:** Extend the existing Node/PostgreSQL API and platform-admin router. Add dedicated marketing domain services and tables, keep reservation locks on `customer_marketing_state`, and send marketing work through a queue separate from order notifications. Extend the React admin and Flutter customer app; nearby discovery computes distance on-device and sends only cafe ID to the API.

**Tech Stack:** Node.js ESM, PostgreSQL/Prisma migrations, node:test, BullMQ/Redis, React/Vite, Flutter/Dart, FCM, foreground-only device location.

## Global Constraints

- Marketing push defaults: 4 per Africa/Cairo day, 4-hour minimum gap (runtime setting 1–24 hours), 10-day customer/cafe cooldown.
- `cohort_window_id` is stable per Cairo-local date and window ordinal; default four equal daily windows, configurable at runtime; `plan_version` is separate.
- Marketing reservation locks only `customer_marketing_state`; never `customer_accounts`.
- Include planned recipients in states `proposed`, `queued`, `reserved`, and `sending` in rotation/cooldown planning; enforce one customer/cafe per day across windows.
- Nearby permission is requested only after a foreground user action. No background location or geofence. The client sends only `cafe_id`; denial leaves manual browse available.
- Keep marketing delivery isolated from transactional order notifications. No allocation ledger tables, fairness credits, global quota locks/counters, `rank_key`, or loyalty/order-attribution implementation.
- Admin is the only campaign creator/approver/sender. Preserve unrelated existing worktree edits.

---

### Task 1: Marketing rules and authorization foundation

**Files:**
- Create: `server/modules/marketing/marketing-policy.js`
- Create: `server/modules/marketing/marketing-policy.test.js`
- Modify: `server/prisma/schema.prisma`
- Create: `server/prisma/migrations/<timestamp>_marketing_foundation/migration.sql`
- Create: `server/services/customer-marketing.service.js`
- Create: `server/services/customer-marketing.service.test.js`
- Modify: `server/index.js`
- Modify: `server/modules/platform/platform.router.js`

**Interfaces:**
- `DEFAULT_MARKETING_POLICY`: Cairo TZ, daily limit 4, min gap 4, max gap validation 1–24, cafe cooldown 240 hours, 4 cohort windows/day.
- `normalizeMarketingPolicy(input)`: validates administrator settings and returns normalized policy or typed validation error.
- Customer API: read/update marketing consent and optional per-cafe mute, authenticated through existing customer sessions.
- Admin API: read/update policy, authenticated through existing platform-admin session only.

- [ ] Add failing node:test cases for policy bounds, customer auth/consent isolation, platform-admin authorization, and transactional notification independence.
- [ ] Run targeted tests and confirm intended failures.
- [ ] Add Prisma models/migration for marketing policy, consent history, state lock row, cafe mutes, and minimal campaign tables to support next phase.
- [ ] Implement policy normalization and HTTP routes with parameterized SQL; consent updates create `customer_marketing_state` lazily and never lock `customer_accounts`.
- [ ] Run targeted tests and Prisma schema validation.

### Task 2: Nearby in-app offer endpoint and mobile foreground flow

**Files:**
- Create: `server/modules/marketing/nearby-offer.service.js`
- Create: `server/modules/marketing/nearby-offer.service.test.js`
- Modify: `server/modules/platform/platform.router.js`
- Modify: `server/index.js`
- Modify: cafe schema/migration as required for public cafe coordinates and per-cafe radius.
- Modify: `cupback_mobile/pubspec.yaml`, `pubspec.lock`, Android manifest, iOS `Info.plist`.
- Modify: `cupback_mobile/lib/core/models/cafe.dart`, `backend_service.dart`, offers/home UI, and localized strings.

**Interfaces:**
- `GET /api/offers/nearby?cafe_id={id}` returns active eligible offer or null; never receives client coordinates.
- Mobile flow asks foreground permission only after tap, downloads cafe coordinates, computes nearest/radius locally, and preserves manual browse on denial.

- [ ] Add failing service and widget tests for invalid cafe, consent/mute/cooldown, client-only distance, permission denial, and manual browse.
- [ ] Verify failing tests.
- [ ] Implement endpoint and client flow with foreground-only permission disclosure and explicit iOS purpose text; no background permission.
- [ ] Run tests, Flutter analyzer, and Android manifest/iOS plist review.

### Task 3: Campaign model, audience preview, cohort planner, and admin UI

**Files:**
- Create: marketing campaign/cohort service and tests under `server/modules/marketing/`.
- Modify: `server/prisma/schema.prisma` and marketing migration.
- Modify: `server/modules/platform/platform.router.js`.
- Modify: `cafe_owner_web/src/utils/api.js` and `PlatformAdminDashboard.jsx` (or add a focused marketing component).

**Interfaces:**
- Admin-only campaign draft/create/edit/approve/schedule/pause/cancel, audience preview, cohort preview/dry-run, policy editor, and report routes.
- Four equal Cairo-day windows by default; no-overlap within a window; actual prior exposures plus active planned recipients influence rotation across all windows.
- Loyalty campaign kind remains schema-capable but is not eligible until completed-order source is verified; no loyalty trigger implementation.

- [ ] Write failing tests for admin-only routes, campaign lifecycle/versioning, audience validation, disjoint cohort assignment, planned activity rotation across 4 windows, and capacity dry-run.
- [ ] Verify failures, then implement set-based SQL with keyset paging and recipient snapshots.
- [ ] Build admin UI connected to real APIs; remove local-only simulation claims from marketing/proximity panel.
- [ ] Run backend tests and web production build.

### Task 4: Atomic reservation, separate marketing queue, and FCM delivery

**Files:**
- Create: delivery service and tests under `server/modules/marketing/` or `server/jobs/`.
- Modify: `server/jobs/queue.js`, `worker.js`, `event-subscriber.js`, platform router and startup/shutdown only as needed.

**Interfaces:**
- Reservation transaction locks `customer_marketing_state` with `FOR UPDATE`, checks consent and all caps/cooldowns, updates recipient, commits before provider call.
- Separate marketing BullMQ queue; transactional/order jobs remain untouched.
- Per-device attempts; unknown provider outcomes conservatively consume quota; idempotent campaign/customer recipients.

- [ ] Add failing tests for concurrent reservations, daily boundary in Africa/Cairo, minimum gap, 10-day cafe cooldown, worker isolation, partial FCM failure, and transactional order availability during marketing lock.
- [ ] Verify failures; implement short reservation transaction and send outside transaction.
- [ ] Run backend test suite; run integration test if PostgreSQL/Redis are reachable.

### Task 5: Test instructions and implementation report

**Files:**
- Modify: relevant README/developer testing notes only where helpful.

- [ ] Document exact local startup, migrations, seed/test account flow without exposing production secrets, and manual checks for consent, admin planner, nearby permission denial, and campaign queue.
- [ ] Run available backend/web/mobile validations; clearly mark infrastructure-dependent checks that cannot run.
- [ ] Report changed files, implemented behavior, test output, Docker/runtime limitations, and exact user steps to try the system.
