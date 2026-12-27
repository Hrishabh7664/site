# Arcade networking contract

Current implementation status: four game transports and simulations, transactional match results, two routed game instances and match history are implemented locally. See [measured load results](phase3-load-report.md) for short 40-player-room tests and their limits.

## Ownership and admission

The lobby uses the existing student JWT and session records. `POST /api/rooms/:code/start` atomically reserves capacity on a registered server in Redis and returns a `server_authoritative` handoff with `sessionId`, `roomCode`, roster and `/game/<owner>/socket.io` path. Redis stores a single `game:session:<sessionId>:owner` containing a server identity and unique process boot ID, plus an expiring handoff. The game server calls `POST /api/internal/game/admit` with the student's bearer token and `x-game-internal-secret`. The main backend checks the active session and roster. The game server checks the process owner again. Nginx denies external `/api/internal/` requests.

The local gateway routes `/game/local-1/socket.io/` and `/game/local-2/socket.io/` to two independent processes. Nginx resolves Docker service names at request time so recreating a backend, frontend or game server container does not require a gateway restart. The allocator prefers the least loaded available process and an atomic Redis script enforces capacity. Each process holds multiple rooms. A crashed process loses its in-memory matches; a new boot ID prevents a restart from adopting them. The main backend marks them interrupted after lease expiry. This is interruption detection, not state recovery.

## Events

Game Socket.IO uses WebSocket transport only and `handshake.auth` of `{token,sessionId}`. Clients send `game:input` with increasing `seq`; Slither uses `angle` in radians and `boost`. Inputs over 45 per second, stale sequences, non-finite angles and out of range movement are rejected. The server sends `game:snapshot` at 15 Hz with nearby snakes, a food delta, rank, alive count and a five-player leaderboard. Snake bodies use compact coordinate arrays with sampled render points; collision uses the full server-side trail. The first snapshot after connection contains all nearby food; later snapshots carry changed food and removed IDs. `game:ended` carries a server computed result.

Slither ticks at 30 Hz independent of browser rendering. Food, movement, growth, collision and scores are computed on the game server. The browser still runs a separate practice simulation without multiplayer results. Per-room metrics track ticks, missed ticks, maximum tick duration, rejected inputs and snapshot bytes.

Territory Trails ticks at 20 Hz with 10 Hz snapshots. The server uses typed arrays for cell ownership and trails. A flood fill handles one completed capture per tick to bound work. Snapshots send a full map at admission and only changed cells in 16 by 16 chunks thereafter. Movement, elimination, respawn, capture and score calculations stay on the server. The browser uses original canvas graphics and sends direction inputs only.

Campus Chess validates moves and end conditions with [chess.js](https://github.com/jhlywa/chess.js), a headless TypeScript chess rules library. The server assigns colors from the admitted roster and validates turn order, promotion, clocks, resignation, draw offers and acceptance. Board snapshots follow moves and a one-second clock timer; there is no continuous simulation or snapshot loop. The browser displays the board and sends move requests. Each side has a five-minute blitz clock or ten-minute rapid clock.

Campus Tanks ticks at 30 Hz and sends 20 Hz snapshots. The server caps movement speed, checks tank and projectile collisions against the selected original Dust or Bunker map, applies damage, respawns destroyed tanks and scores eliminations. Team mode blocks friendly fire. The browser interpolates between snapshots and sends movement, aim and fire inputs; the server never accepts client damage or score claims.

## Remaining gates

`POST /api/internal/game/result` accepts only the shared internal secret and the match's assigned server ID. The main backend validates the game, roster, ranking and timestamps, then updates match and participant rows in one PostgreSQL transaction. Duplicate identical results are idempotent; conflicting results are rejected. Clients cannot submit results through `/api/session/result`. Failed internal submissions stay in Redis for retry. `GET /api/matches` returns only the requesting student's match history. Friend and group invitations reuse the authenticated messaging service's `game_invite` messages, with a join link that uses the room code.

Desktop/mobile signed-out browser smoke tests, fixture-backed launch tests for all four clients, and service restart checks passed. Authenticated gameplay browser tests, sustained load and internet latency measurements remain open in [the Phase 3 status](phase3-arcade.md). Mini Militia style gameplay remains Coming Soon. The gateway routes the two named local instances; adding public routes for further instances requires gateway configuration. `/metrics` is for internal observation and is not routed through the public gateway.
