# Cafe owner dashboard hardening plan

## Objective

Resolve the eight reported defects across order persistence, Prisma/migrations, staff RBAC, reporting, runtime loading, settings persistence, indexes, and production image storage. Preserve the existing legacy-compatible runtime format while introducing a relational path safely.

## Tasks

1. **Move runtime DDL into migrations.** Add a migration for loyalty tables and the offers/orders columns and indexes created by `ensureCafeLoyaltySchema` and `ensureCafeOffersSchema`. Remove runtime `CREATE`/`ALTER` ownership from those services after confirming migration compatibility. Make migrations and Prisma models describe the deployed schema; retain the legacy `orders` table contract used by current routes and seed scripts rather than switching the application to the unfinished enterprise `Order` model.
2. **Make order writes atomic.** Refactor order creation to write the legacy `orders` row, legacy `order_items`, customer aggregate, `runtime_records` snapshot, and `outbox_events` in one Prisma transaction. Update in-memory state only after commit. Remove swallowed relational write errors. Keep idempotency and discount consumption consistent with the transaction boundary.
3. **Fix staff bootstrap and route permissions.** Allow authenticated staff to call the owner dashboard bootstrap endpoint, but return only data covered by their permissions. Align finance with `payroll`, reviews with the intended review permission policy, and GET staff with manager/payroll checks; keep staff mutations owner-only.
4. **Use complete relational report inputs.** Replace the 2,000-runtime-record product aggregation in sales and discount analytics with SQL aggregation over relational order lines; add the needed compatibility migration and indexes. Remove expression wrappers that prevent trigram/stamp indexes from matching their query predicates.
5. **Reduce unbounded runtime loading.** Remove completed order history from startup state and dashboard bootstrap. Read order pages and popular products from indexed PostgreSQL queries with bounded pagination; retain only operationally needed state in runtime records.
6. **Persist or remove settings UI.** Inspect every SettingsPage tab and its save path. Persist supported settings in a cafe-scoped table/endpoint restricted to owners, or remove controls that cannot be saved. Rename the settings export file to a generic CupBack name.
7. **Make production image storage explicit.** Require a valid data URL for uploads. In production, require S3 configuration and fail clearly when S3 upload fails; do not write a local fallback. Keep local storage for development only.
8. **Static review and report.** Inspect diffs for each touched boundary, check migration/schema agreement, report files and remaining limitations. Do not run tests/build/migrations in this task.

## Scope notes

- Current runtime records use legacy JSON order snapshots for live events and display. The migration strategy must preserve these records during rollout.
- The enterprise `Order` Prisma model is not used by current runtime routes but maps to the same physical `orders` table; it must not be treated as deployable until an explicit data migration converts the legacy table.
- Do not change unrelated mobile or platform-admin flows.
