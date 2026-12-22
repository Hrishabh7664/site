# ADR-005: Internal layers and provider seam

**Status:** Proposed

## Context

The current server composition root and room service access database clients directly. The web package separates API, socket, and lobby state helpers. No formal internal layer rules or provider seam are present.

## Decision

No provider-seam decision is recorded. Consider explicit database, Redis, auth, and telemetry providers before adding layers. Current package boundaries are checked independently.

## Consequences

Do not claim a Types → Config → Repo → Service → Runtime → UI architecture. New internal layering requires an accepted ADR and migration plan.

## Verification

`apps/server/src/index.ts`, `apps/server/src/db/clients.ts`, `apps/server/src/services/roomService.ts`, and `apps/web/src/services/`.
