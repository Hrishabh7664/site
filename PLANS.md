# Current plan

## Current phase and acceptance gate

**Current phase:** Phase 3 arcade on `feat/phase2-social`. Phase 2 social and unified authentication remain in place. Four game simulations and clients, server-only result persistence, two routed game instances and match history are implemented locally. Short load tests, desktop/mobile smoke tests and fixture-backed browser launches pass; live authenticated browser gameplay and sustained load remain open. See [Phase 3 status](docs/phase3-arcade.md), [measured load report](docs/phase3-load-report.md) and [ADR-006](docs/adr/006-authoritative-arcade.md).

## Ordered work

1. Shared authoritative game server foundation and routing.
2. Slither migration and gameplay verification.
3. Paper.io style territory game.
4. Chess.
5. Tanks.
6. Trusted results, history and multi-instance coordination.
7. Load testing and optimization, then acceptance verification.

## Out of scope this session

- Leaderboards and tournaments.
- Tournament behavior and Phase 4 work.
- Public deployment and production admission of unverified historical accounts.

## Decision log

See [ADR index](docs/adr/README.md). Proposed decisions are not implementation authorization.

## How to resume

Read `AGENTS.md`, then this file, `ARCHITECTURE.md`, the relevant ADRs, and the source files linked from the architecture map. Verify status again before acting; treat README-only claims as provisional.
