# Relational Catalog, Runtime Cache, and Queue Foundations

> Inline execution authorized by the user. Preserve existing PostgreSQL and local JSON data; never reset or truncate existing state.

## Goal
Make catalog configuration and categories relational and enforce cafe-scoped references; keep order placement online-only and database-authoritative; add Redis cache, durable outbox + BullMQ dispatch, and explicitly role-derived job priority; organize backend modules incrementally and remove only proven-dead artifacts.

## Findings
- `schema.prisma` describes many normalized entities, but deployed migration history creates only legacy `cafes/products/orders/order_items/cafe_offers/customers`, then a JSONB `runtime_records` table and owner accounts.
- Runtime API currently hydrates the full application into memory and writes JSONB records. The normalized schema is not the live source of truth.
- Legacy catalog IDs (`cafe_1`, `prod-1`) and incomplete old tables do not match the UUID-oriented schema; migration must create canonical rows with compatibility IDs and preserve JSON snapshots until reconciliation.
- `docker-compose.yml` only runs PostgreSQL and pgAdmin. No Redis, shared limiter, worker, or queue exists. The API is single instance; in-memory SSE/rate limits are not cluster-safe.

## Phases
1. **Database foundation:** [x] additive migrations for normalized cafe categories/products/variants/options, appearance, outbox, and platform-admin account; legacy snapshots preserved. [x] Idempotent backfill applied and count-checked.
2. **Domain persistence:** [x] API catalog reads and product writes now use normalized PostgreSQL tables; database refresh happens before order pricing/availability validation. [ ] Orders/offers/customers and other non-catalog domains still use the compatibility runtime-record store and need their own migration.
3. **Cache and jobs:** [x] Redis per-cafe catalog cache, shared Redis rate limiting with local fallback, BullMQ worker, PostgreSQL transactional outbox, committed-event pub/sub, and server-assigned cafe-owner/customer priority. [ ] Platform-admin account/login and priority rank exist, but platform-admin management routes/UI are not implemented yet.
4. **Structure and cleanup:** [x] Extracted catalog storage/cache and job queue/worker modules; launch aliases route to canonical launchers, launchers start Docker, migrations, API, and worker. [ ] `server/index.js` remains the HTTP router; no user files with ambiguous purpose were deleted.
5. **Static checks:** [x] JavaScript syntax, Prisma schema validation, web production build, Docker Compose config, migration status, catalog row-count backfill, and FK/category uniqueness integrity query. No test suite was run.

## Applied locally
- Migrations `20261115120000_relational_catalog_outbox` and `20261115130000_platform_admin_accounts` are deployed to the running local PostgreSQL database.
- Backfill produced 4 cafes, 5 normalized categories, 9 products, 2 size variants, and 3 option groups; no orphan products or duplicate category keys were found.

## Safety constraints
- PostgreSQL is the source of truth; Redis is disposable cache/transport.
- Outbox row and order commit in one PostgreSQL transaction. Redis outage cannot lose accepted order; dispatcher retries.
- Never enqueue offline customer orders; client can retain draft cart locally but API must confirm order before clearing it.
- Do not accept priority/role from client payload. RBAC governs permission; queue priority only schedules non-critical background tasks.
- Preserve user edits and existing local DB volume. No `migrate reset`, `DROP`, or `TRUNCATE`.
