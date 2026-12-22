# ADR-002: Auth scope and account storage

**Status:** Proposed

## Context

This revision implements `/api/auth/dev-login`, storing username, display name, avatar URL, and flair in PostgreSQL and issuing a seven-day JWT. README describes domain-locked OTP auth, which is not implemented here.

## Decision

No production authentication decision is recorded. Options to evaluate include retaining development login for local use, adding domain-verified OTP, or using another verified identity provider. Decide session and refresh-token storage with that choice.

## Consequences

Do not describe accounts as verified students or implement a production auth flow based on this proposal.

## Verification

Current behavior: `apps/server/src/index.ts` and `apps/server/src/db/schema.sql`. OTP behavior is unimplemented in this checkout.
