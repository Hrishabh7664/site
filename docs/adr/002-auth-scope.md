# ADR-002: Auth scope and account storage

**Status:** Accepted

## Context

The landing page previously displayed a mock OTP screen and the arcade used `/api/auth/dev-login`. Password account code from `613baee` provided an existing foundation.

## Decision

Use a configured college-domain allowlist, password signup/login with Argon2id, email ownership codes, short-lived access JWTs, and database-backed rotating refresh sessions. The web and arcade share one token. Codes are delivered through an SMTP provider and captured by Mailpit locally. See [auth details](../auth.md).

## Consequences

New users do not receive a session until they confirm the emailed code. Existing password accounts retain access through `access_approved_at`; this is an approval bridge and does not claim historical mailbox verification. Production must configure the real domain allowlist and SMTP provider.

## Verification

`apps/server/src/auth.ts`, `apps/server/src/services/mailer.ts`, `apps/server/migrations/0003_auth_security.sql`, `apps/web/src/components/AuthLanding.tsx`, and the auth integration test.
