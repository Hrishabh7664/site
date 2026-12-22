# ADR-004: Tournaments and result trust

**Status:** Proposed

## Context

README mentions admin-controlled tournaments and validated results. This revision has no tournament module, and `/api/session/result` returns HTTP 501. The lobby handoff is host-authoritative.

## Decision

No tournament decision is recorded. Evaluate isolation boundaries, tournament start authorization, progression rules, and trusted result verification before implementation. Host-submitted scores alone must not be described as server-validated.

## Consequences

Tournament behavior, winner advancement, and result trust remain out of scope and provisional.

## Verification

`apps/server/src/index.ts` and `apps/server/src/services/roomService.ts`.
