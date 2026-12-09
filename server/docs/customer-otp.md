# Customer OTP authentication

## Local development

The mock SMS provider is available only when `NODE_ENV` is explicitly set to
`development` or `test`. It does not send SMS; it returns the verification code
in the API response for local testing.

Copy `.env.example` to `.env` in the server directory, replace the blank
secrets with random values, and keep `.env` out of source control:

```text
NODE_ENV=development
SMS_PROVIDER=mock
AUTH_TOKEN_SECRET=<random secret of at least 32 bytes>
OTP_HASH_SECRET=<different random secret of at least 32 bytes>
```

Do not use the mock provider or expose its development-code response in a
production environment. The API refuses to construct a mock provider when
`NODE_ENV=production`, and it also refuses to default to the mock provider if
`NODE_ENV` is missing or unrecognized.

## Request concurrency and persistence

Each OTP request reserves its challenge and updates the existing PostgreSQL
rate-limit buckets in one transaction. Before checking the cooldown, the
repository takes a transaction-scoped PostgreSQL advisory lock for
`otp-request:<purpose>:<phoneHash>`. `phoneHash` is the HMAC of the canonical
phone number, so raw phone numbers are not used as lock keys. The lock is
shared by all API instances using the same OTP hash secret and is released
automatically when the reservation transaction commits or rolls back.

The purpose is part of the lock key, so login and phone-change cooldown
decisions are separate. Requests for the same canonical phone and purpose
share the cooldown even if different customer accounts initiate them. The
PostgreSQL 64-bit advisory-key hash has a negligible collision probability; a
collision can only cause unrelated requests to wait briefly, not bypass a
cooldown.

The database reservation commits before the SMS provider is called. Provider
rejections mark the challenge failed, allowing a retry without the resend
cooldown; rate-limit accounting remains in effect. If a provider accepts a
message but the subsequent database update fails, external delivery and
database state cannot be made atomic by the current provider interface. The
request fails explicitly, and a future provider adapter should support an
idempotency key before stronger delivery guarantees are claimed.

## Production setup

No real SMS-provider adapter is included yet. Before enabling customer OTP in
production, add and test an adapter that implements `sendSms({ to, message,
reference })` and returns `{ accepted: true, messageId }` only after the provider
accepts the message. Register the adapter in the server's SMS provider factory
and declare its required environment variable names. Configure `SMS_PROVIDER`
to that adapter's registered name; production startup fails if the provider is
missing, unregistered, or missing required configuration.

Keep `AUTH_TOKEN_SECRET` and `OTP_HASH_SECRET` as separate, randomly generated
secrets of at least 32 bytes. Store them in the deployment's secret manager,
never in source control or client builds. Set `NODE_ENV=production`.
The server accepts only `development`, `test`, or `production`; production
requires PostgreSQL storage, `DATABASE_URL`, `REDIS_URL`, `ALLOWED_ORIGINS`,
and a non-mock registered SMS provider. Missing or invalid settings fail
startup without starting the development JSON fallback. See
`.env.production.example` for a placeholder-only template.

## Provider information needed before integration

Provide the SMS vendor's official integration documentation and confirm:

- Supported destinations and required phone-number format, including Egypt.
- Authentication method, API endpoint, sender-ID requirements, and account
  setup steps.
- Request and response schemas, accepted-message semantics, and provider error
  codes.
- Rate limits, delivery latency expectations, message/template restrictions,
  and production-vs-sandbox behavior.
- Whether delivery callbacks are available, how they are authenticated, and
  what event identifiers they provide.
- The expected sender name and approved Arabic/English OTP message templates.

Do not send provider credentials in chat or commit them. Configure secrets only
in the server's deployment environment.
