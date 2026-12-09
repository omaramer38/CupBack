# Marketing Rate Limit Hardening Implementation Plan

**Goal:** Keep FCM device sends within the sliding 60-second quota when provider outcomes are ambiguous or database fallback sends last longer than a minute.

**Architecture:** Redis remains the shared atomic sliding-window budget. PostgreSQL fallback must keep every in-flight device represented until its FCM outcome is durably recorded, and ambiguous provider outcomes consume quota conservatively. Tests will exercise the dispatch service through its existing dependency-injection seams.

**Tech Stack:** Node.js, PostgreSQL/Prisma raw SQL, Redis Lua, Node test runner.

## Global Constraints

- Preserve the project guardrails: parameterized SQL, bounded batches, and low database load.
- Do not run migrations against a live database during this task.
- Keep provider calls outside database transactions.

---

### Task 1: Treat ambiguous FCM failures conservatively

**Files:**
- Modify: `server/modules/marketing/marketing-dispatch.service.js`
- Test: `server/test/marketing-favorite-priority.test.js`

- [ ] Add a regression test where the FCM promise rejects after dispatch begins; assert the quota is not refunded and the recipient is recorded as unknown.
- [ ] Run the focused test and verify it fails because quota is refunded.
- [ ] Change refund behavior so only a positively identified pre-dispatch failure can refund quota; an ambiguous provider rejection keeps the reservation.
- [ ] Run the focused test, then the complete backend suite.

### Task 2: Keep PostgreSQL fallback reservations visible for the full send

**Files:**
- Modify: `server/modules/marketing/marketing-dispatch.service.js`
- Test: `server/test/marketing-favorite-priority.test.js`

- [ ] Add a regression test asserting the in-flight fallback reservation is not excluded solely because it is older than 60 seconds while its state remains `sending`.
- [ ] Run the focused test and verify it fails against the time-bounded in-flight count.
- [ ] Count all active `sending` device reservations in the fallback; their quota remains occupied until the recipient leaves `sending` and its delivery attempts are written.
- [ ] Run the focused test, full backend suite, and syntax checks.

### Task 3: Review the change

**Files:**
- Review: `server/modules/marketing/marketing-dispatch.service.js`
- Review: `server/test/marketing-favorite-priority.test.js`

- [ ] Inspect the final diff for concurrency gaps, provider/database transaction boundaries, and test coverage.
- [ ] Report tests run and any limits of local verification.
