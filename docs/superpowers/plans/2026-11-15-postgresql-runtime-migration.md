# PostgreSQL Runtime Migration Implementation Plan

> **For agentic workers:** Execute inline in this session. Keep the legacy JSON file as a read-only migration source until PostgreSQL has been populated and verified.

**Goal:** Make PostgreSQL the backend's persistent source of truth for cafe records, menus, orders, offers, customers, branding, and runtime metadata while preserving the existing HTTP API contract.

**Architecture:** Add a PostgreSQL-backed repository using Prisma and a migration path from `server/data/cupback_db.json`. Persist individual runtime records in PostgreSQL JSONB rows keyed by collection and record ID so all existing fields survive the transition; keep database reads/writes behind a repository module and keep realtime events in the HTTP layer. Add explicit storage mode configuration so production can require PostgreSQL and local development can intentionally use legacy JSON until PostgreSQL is available.

**Tech Stack:** Node.js ES modules, Prisma 5, PostgreSQL 16, Docker Compose.

## Global Constraints

- Never overwrite or delete the legacy JSON file during migration.
- Do not report PostgreSQL as active unless a live connection and migration have succeeded.
- Preserve the existing API response shapes and current JSON IDs.
- Do not run or add tests unless the user asks.

---

### Task 1: Add a safe PostgreSQL persistence model

**Files:**
- Modify: `server/prisma/schema.prisma`
- Create: `server/prisma/migrations/<timestamp>_runtime_records/migration.sql`

- [ ] Add a `RuntimeRecord` model/table with `collection`, `recordId`, JSONB `payload`, timestamps, a compound unique key on collection and record ID, and an index on collection.
- [ ] Create a SQL migration matching the Prisma model without changing existing enterprise tables.

### Task 2: Add a repository and one-time JSON importer

**Files:**
- Create: `server/storage/runtime-store.js`
- Create: `server/scripts/migrate-json-to-postgres.js`
- Modify: `server/package.json`

- [ ] Implement loading and saving cafe records as individual rows, preserving nested menus/orders/offers/customers and metadata in the payload.
- [ ] Make the importer idempotent and non-destructive: upsert records in a transaction, verify counts, and leave the JSON source intact.
- [ ] Add npm scripts for Prisma generate/deploy and the JSON import.

### Task 3: Connect the HTTP server to the repository

**Files:**
- Modify: `server/index.js`
- Modify: `server/.env.example`
- Modify: `docker-compose.yml`

- [ ] Load initial state from PostgreSQL when `STORAGE_DRIVER=postgres`; keep JSON mode explicitly opt-in for local fallback.
- [ ] Persist mutations to PostgreSQL before returning success and broadcasting realtime events.
- [ ] Add PostgreSQL health checks and an explicit storage-mode configuration.

### Task 4: Document migration and operating mode

**Files:**
- Modify: `README.md`
- Modify: `run_migrations.bat`

- [ ] Document starting PostgreSQL, applying migrations, importing JSON, and selecting PostgreSQL mode.
- [ ] Document backup/restore and the requirement to verify the database before removing the legacy JSON file.

