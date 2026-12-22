# ADR-003: Social content, anonymity, and voting

**Status:** Proposed

## Context

README describes posts, comments, anonymous content with retained authors, moderation access, and one vote per user. This revision has only a `users` table and no social content or voting routes.

## Decision

No social content decision is recorded. Before implementation, decide author retention and audit access, anonymous visibility, vote uniqueness and switching, and moderation policy in separate scoped proposals.

## Consequences

README descriptions are provisional. No schema or API behavior can be inferred from them.

## Verification

`apps/server/src/db/schema.sql` and `apps/server/src/index.ts` contain no social content schema or endpoints.
