# Marketing Notification Review Fixes

**Goal:** Close the verified correctness, security, queue-growth, query, and account-switching issues while preserving order-notification queue priority.

**Architecture:** Keep order notifications on their existing low-priority event path. Validate media at service and route boundaries, make queue jobs stable/idempotent while allowing retries, remove non-indexable phone matching, and page cohort planning. Correct partial provider outcomes and make device registration safely account-scoped. Reduce campaign-list aggregation work with bounded query shape and indexes where supported.

**Tech Stack:** Node.js, PostgreSQL/Prisma, BullMQ/Redis, Flutter, Node test runner.

## Constraints

- Preserve authentication and device ownership checks.
- Parameterize SQL and bound all batches.
- Do not run migrations against a live database.
- Keep order notification jobs at their existing priority.
- Run regression tests before implementation and full relevant suites after.

---

### Work units

1. Fix mixed accepted/unknown campaign outcome and test multi-chunk sends.
2. Add APNs sound and bounded parallel/multicast order sends without changing queue priority; test ordering/dispatch behavior.
3. Validate campaign and test-push image URLs; test invalid schemes and accepted URLs.
4. Prevent repeated BullMQ enqueue during backlog with durable/idempotent claim semantics; test duplicate dispatch cycles and retry behavior.
5. Remove `RIGHT(phone_number, 10)` from test-push matching using normalized/indexable matching; add migration and query test.
6. Bound/correctly shape `listCampaigns` attribution and test returned aggregates; document that scale approval needs production-like EXPLAIN/load evidence.
7. Replace the 50k partial-plan ceiling with bounded keyset/chunk processing, preserving explicit consent and memory bounds; test >50k behavior.
8. Make push-device ownership switch recoverable without allowing arbitrary cross-account takeover; test offline logout/account switch and ownership authorization.
9. Run backend and mobile tests available locally, syntax checks, inspect diff, and report live/infrastructure tests not performed.
