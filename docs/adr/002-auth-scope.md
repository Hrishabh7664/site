# ADR-002: Auth scope and account storage

**Status:** Accepted

## Context

The landing page previously displayed a mock OTP screen and the arcade used `/api/auth/dev-login`. Password account code from `613baee` provided an existing foundation.

## Decision

Use server-validated college email format and password signup/login, Argon2id hashing, short-lived access JWTs, and database-backed rotating refresh sessions. The web and arcade share one token. OTP is not implemented. See [auth details](../auth.md).

## Consequences

Email format is checked but mailbox ownership is not verified. Deployments requiring proof of email ownership must add it before making that claim.

## Verification

`apps/server/src/auth.ts`, `apps/server/src/index.ts`, `apps/server/migrations/`, and `apps/web/src/App.tsx`.
