# CupBack SaaS Engineering Guardrails (50k–100k+ Users)

Every feature, endpoint, query, and UI change across `server/`, `cafe_owner_web/`, and `cupback_mobile/` MUST satisfy these three pillars:

## 1. High Security (Priority #1)
- Enforce authentication and role/ownership checks on every endpoint (`session.sub`, `customer.id`, `cafeId` scoping); never trust client-supplied IDs.
- Use parameterized SQL (`$1, $2...`) and strict allowlists for dynamic filters/JSON selectors; never interpolate user input into SQL or regexes.
- Validate uploaded media by binary magic bytes (PNG/JPEG/WebP/GIF) in addition to MIME/extension checks, and enforce tight size limits.

## 2. Zero N+1 Queries & Low VPS/DB Load
- Never write N+1 loops, per-user correlated subqueries over `customer_accounts`/`orders`, or unbounded `SELECT` queries that load entire tables into Node.js RAM.
- Keep SQL joins index-friendly (avoid `OR` + `RIGHT(...)` or functions on indexed columns).
- Paginate all list/recipient endpoints (`LIMIT`/`OFFSET` or cursor) and chunk large writes (`jsonb_to_recordset` / batch inserts <= 2,000 rows).
- Use Redis/in-memory TTL caching + `Cache-Control` headers for high-read endpoints (e.g., cafe lists, coordinates, public config).
- Keep background workers adaptive (exponential backoff / longer idle sleeps when no work is pending; avoid 1-second unconditional DB polling).

## 3. Low AWS & Infrastructure Cost
- Compress and resize images client-side (e.g., WebP/JPEG max `1024px` width) before uploading; serve media via S3 + CloudFront with `Cache-Control: public, max-age=31536000, immutable` when configured.
- Batch external provider calls (e.g., FCM `sendEachForMulticast` up to 500 tokens) and periodically disable stale push tokens/devices.
- Prefer targeted audience filters over unsegmented blasts to minimize bandwidth, FCM/worker load, and user opt-outs.

## 4. Hard Invariants
- Single canonical phone format (`20...` via `normalizePhone()` / `canonicalizeEgyptianPhone()`) across `customers.phone`, `orders."customerPhone"`, `customer_accounts.phone_number`, and `platform_customer_blocks.phone_key`. Compare stored phone columns directly with equality predicates; never compute `right(regexp_replace(...))` on read.
- Expected 4xx client errors log a single-line structured warning with no stack trace; keep stack traces for 5xx errors only.
- PostgreSQL is the sole storage driver (`STORAGE_DRIVER=postgres`); no JSON or in-memory storage fallback.
- Distributed locks (`acquireDistributedOrderLock`) must use Redis only and fail closed with `503` when Redis is unavailable; no in-memory lock fallback.

## 5. Definition of Done
- Full server test suite (`npm --prefix server test`) must pass with **live PostgreSQL** and **live Redis** (`0` failures, `0` skipped) before considering a task done.
- Commit after every completed task with a dedicated commit and report the commit hash; never bundle two tasks into one commit.
