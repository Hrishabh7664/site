# ADR-001: Arcade lobby and host-authoritative handoff

Historical MVP decision. Superseded for competitive gameplay by [ADR-006](006-authoritative-arcade.md).

**Status:** Accepted

## Context

The lobby manages room lifecycle and hands off matches. Slither uses peer signaling and host-authoritative gameplay.

## Decision

Keep lobby coordination and game simulation separate. The lobby authenticates socket connections, authorizes room membership, and relays `rtc:signal`; the game host owns the Slither simulation.

## Consequences

The handoff identifies `host_authoritative`. The server does not establish trusted game results; `/api/session/result` remains unimplemented.

## Verification

`apps/server/src/index.ts`, `apps/server/src/services/roomService.ts`, and `apps/games/slither/src/net/peerSession.ts`.
