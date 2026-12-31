# ADR-004: Tournament module and result trust

**Status:** Accepted for single-elimination tournaments

## Context

Guild already has tournament enrollment, private Arcade rooms, and an authenticated game-server results pipeline. College-wide, branch, friend-group and private competitions need their own eligibility rules and transactional progression.

## Decision

Persist the seeded competition, participants, fixtures and placements in PostgreSQL. Use private Arcade rooms restricted to the fixture roster. When a game starts, bind its server-owned session to exactly one fixture in the same transaction as the match record. Advance the bracket during trusted result completion, with the tournament row locked. Use the existing result digest to make retrying a result idempotent.

Team events combine scores reported by the existing individual-player simulations. Chess uses individual entry. The Arcade keeps gameplay and tournament administration separate from the game-server instances.

## Consequences

Existing matches and enrollments remain available. Scope checks apply to registration, tournament reads and bracket updates. A user who guesses a tournament room code still needs to be on the fixture roster. The [rules and progression contract](../tournaments.md#brackets-and-match-decisions) defines seeding, byes and how the scheduler handles missed starts.

## Verification

The regression suites cover seeding, byes, roster admission, concurrent result submission, team scoring, the third-place playoff and an authenticated Chess final. See `apps/server/tests/tournamentBrackets.integration.test.mjs` and `apps/web/tests/e2e/tournamentMatch.spec.ts`.
