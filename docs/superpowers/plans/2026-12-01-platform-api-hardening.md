# Platform API Hardening Implementation Plan

> **For agentic workers:** Inline execution for this user request.

**Goal:** Close the six reported platform API security and integrity gaps.

**Architecture:** Revoke platform sessions through an account timestamp checked against each signed token, require a CSRF cookie/header pair on unsafe platform requests, and apply shared IP/account rate limits. Keep route validation in service boundaries, make onboarding transactional, and return generic server errors while preserving internal logs.

**Tech Stack:** Node.js HTTP server, Prisma/PostgreSQL, Redis shared rate limiter, React fetch client.

## Global Constraints

- Enforce authentication and role/ownership checks on every endpoint.
- Use parameterized SQL and validate all external values.
- Keep request body limits specific to payload purpose.

---

### Task 1: Session revocation and CSRF

**Files:** `server/prisma/migrations`, `server/index.js`, `server/services/http-response.service.js`, `cafe_owner_web/src/utils/api.js`

- Add `session_revoked_before` to platform admin accounts.
- Check active state and token issue time on platform session and API access.
- Revoke all admin sessions on logout, issue a CSRF cookie at login, and require its matching header for unsafe platform requests.

### Task 2: Platform request limits and payload bounds

**Files:** `server/index.js`

- Apply shared IP and admin rate limits to authenticated platform routes.
- Use 256 KiB JSON limits generally and a dedicated 2.5 MiB limit for image upload.

### Task 3: Atomic and validated cafe onboarding

**Files:** `server/modules/platform/cafes.service.js`

- Validate required fields, phone/password pairing, duration, fees, and commission before writing.
- Run all related inserts in a single Prisma transaction.

### Task 4: Safe errors and response headers

**Files:** `server/modules/platform/platform.router.js`, `server/services/http-response.service.js`

- Return generic 500 responses for unexpected failures and preserve detailed server logs.
- Add baseline JSON security headers.

### Task 5: Verification

**Files:** focused tests for sessions, request validation, and safe errors.

- Add regression coverage and run the affected server/web test suites.
