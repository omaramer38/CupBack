# Product-Level Discounts and Reporting Implementation Plan

> **For agentic workers:** Inline execution in the current session. Steps use checkbox syntax for tracking.

**Goal:** Let cafe owners configure discounts for individual products, preserve before/after prices and discount/profit data on every order line, and report discounted versus full-price sales to cafe owners and platform admins.

**Architecture:** Store discount configuration with the existing normalized catalog metadata and expose it through the catalog API. Apply discounts server-side during order pricing, persisting immutable line snapshots with list price, paid price, discount and cost basis. Aggregate order snapshots in authorized cafe and platform reporting endpoints and surface the results in management screens.

**Tech Stack:** Node.js HTTP API, PostgreSQL/Prisma, normalized catalog and runtime records, React/Vite cafe owner portal.

## Global Constraints

- Prices are stored and calculated in Egyptian piastres (integer minor units).
- Discounted prices are calculated on the server; client supplied totals are not trusted.
- Historical order-line snapshots remain stable when product price, cost, or discount settings change.
- Cafe owners can see their own cafe only; platform admins can see any cafe or all cafes.
- Existing offers and order-level discounts remain supported.

---

### Task 1: Product discount settings and order price snapshots

**Files:** `server/index.js`, `server/storage/catalog-store.js`, `server/test/` (existing test suite only if the user requests tests), `server/prisma/schema.prisma` only if a normalized field is required.

- [x] Add validated product discount type/value/active fields to create and update flows.
- [x] Preserve configuration through normalized catalog serialization.
- [ ] Apply fixed or percentage discounts to matching product base price in server order pricing, with date boundaries and no negative prices.
- [x] Store list unit price, sale unit price, per-unit/line discount, and cost basis in immutable order details.
- [x] Keep add-ons and sizes priced according to their existing rules and define product discount against the selected product size; paid add-ons keep their existing prices.

### Task 2: Discount analytics API with access control

**Files:** `server/index.js`, `server/modules/platform/platform.router.js`, `server/modules/platform/cafes.service.js` or focused analytics service.

- [x] Aggregate persisted order-line snapshots by cafe/product (all time).
- [x] Return discounted/full-price units, gross list sales, product discount amount, net sales, captured product cost and estimated gross profit.
- [x] Add cafe-owner endpoint scoped to the session cafe and platform-admin endpoint supporting cafe filter/all cafes.
- [x] Include order-level discounts separately so product discounts are not double-counted.

### Task 3: Owner product editor and discount report

**Files:** `cafe_owner_web/src/App.jsx`, `cafe_owner_web/src/utils/api.js`, `cafe_owner_web/src/components/ReportsPage.jsx` or a focused component.

- [x] Add active, percentage/fixed, value, cost, and optional schedule inputs to product editing.
- [x] Show list and discounted prices in owner and customer menu previews.
- [x] Add a separate live product discount report backed by the API.
- [x] Add detailed discounted versus full-price product sales and profit breakdown.

### Task 4: Platform admin visibility and invoice/order details

**Files:** `cafe_owner_web/src/components/PlatformAdminDashboard.jsx`, `server/modules/platform/platform.router.js`.

- [x] Add all-cafe and per-cafe discount summary for platform admin.
- [x] Ensure cafe order invoices show each line's list price, product discount, paid price, and separate order discount.
- [x] Enforce cafe-owner and platform-admin access boundaries. The product discount migration was applied. Frontend tests/build were not run.

## Self-review

- Product-only versus order-level discounts are represented separately to avoid double counting.
- Line snapshots capture enough information to reconstruct historic gross sales, discounts, net sales, and estimated gross profit.
- The report and editor tasks cover owner and platform admin visibility.
