# Quality score

Conservative snapshot for revision `e020f9d`. Grades measure visible evidence, not production readiness. No domain receives A without direct code or test evidence.

| Domain | Server | Web UI | Data/runtime | Last updated |
| --- | --- | --- | --- | --- |
| Account auth | C — password signup, JWT and refresh in [auth routes](../apps/server/src/auth.ts) | C — landing forms and [API client](../apps/web/src/services/api.ts) | C — account and session [migrations](../apps/server/migrations/meta/_journal.json) | 2026-12-22 |
| Gaming lobby | C — routes and socket handlers in [server entry](../apps/server/src/index.ts) | C — state handlers in [lobby store](../apps/web/src/services/lobbyStore.ts) | C — Redis room lifecycle in [room service](../apps/server/src/services/roomService.ts) | 2026-12-22 |
| Slither handoff | C — host handoff in [room service](../apps/server/src/services/roomService.ts) | C — host model in [game canvas](../apps/games/slither/src/GameCanvas.tsx) | C — peer signaling in [peer session](../apps/games/slither/src/net/peerSession.ts) | 2026-12-22 |
| Social domains | UNVERIFIED — no implementation found | UNVERIFIED — no backend integration found | UNVERIFIED — no tables found | 2026-12-22 |
| Tournaments and results | F — result route returns 501 in [server entry](../apps/server/src/index.ts) | UNVERIFIED — no tournament UI found | UNVERIFIED — no tournament tables found | 2026-12-22 |

Builds can increase confidence in compilation but do not establish runtime correctness. No test scripts or test files exist in this checkout.
