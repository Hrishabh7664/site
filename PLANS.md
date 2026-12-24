# Current plan

## Current phase and acceptance gate

**Current phase:** Phase 2 social modules on `feat/phase2-social`, based on completed Phase 1 foundation. The campus feed and community discussion share posts and comments; friendships, blocking, messaging, confessions, College Corner, discovery, Tech Hub, and notifications are implemented. Local and GCS-compatible media providers and the social frontend integration pass are implemented. API, browser, and restart regressions are recorded in `docs/phase2-verification.md`. Existing password accounts have legacy access approval; production admission policy must review them. Results and leaderboards remain out of scope: `/api/session/result` returns 501.

## Ordered work

1. Land and test posts, community threads, comments, polls, votes, reports, and local attachments.
2. Complete friendships and blocking, then connect friends-only profile visibility.
3. Add authorized private and group messaging with realtime delivery.
4. Implement confessions, College Corner, discovery, Tech Hub, and notifications in tested modules.
5. Run end-to-end social, migration, auth, gaming, and restart regression checks before the Phase 2 acceptance gate.

## Out of scope this session

- Leaderboards and tournaments.
- Tournament behavior, result persistence, game scoring validation, and new games.
- Public deployment and production admission of unverified historical accounts.

## Decision log

See [ADR index](docs/adr/README.md). Proposed decisions are not implementation authorization.

## How to resume

Read `AGENTS.md`, then this file, `ARCHITECTURE.md`, the relevant ADRs, and the source files linked from the architecture map. Verify status again before acting; treat README-only claims as provisional.
