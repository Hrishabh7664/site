# Arcade networking contract

Current implementation status: Slither, Territory Trails, Campus Chess and Campus Tanks transport and simulations are implemented locally. Result persistence, multi-instance public routing, gameplay browser tests and measured 40-player capacity remain pending.

## Ownership and admission

The lobby uses the existing student JWT and session records. `POST /api/rooms/:code/start` atomically reserves capacity on `gameserver:instance:local-1` in Redis and returns a `server_authoritative` handoff with `sessionId`, `roomCode`, roster and `/game/socket.io` path. Redis stores a single `game:session:<sessionId>:owner` and an expiring handoff. The game server calls `POST /api/internal/game/admit` with the student's bearer token and `x-game-internal-secret`. The main backend checks the active session and roster. The game server checks the owner again. Nginx denies external `/api/internal/` requests.

The local gateway routes `/game/socket.io/` to one game server. Public routing to additional owners is not implemented yet. A crashed process loses its in-memory match; the lease expires and the client cannot resume that match.

## Events

Game Socket.IO uses WebSocket transport only and `handshake.auth` of `{token,sessionId}`. Clients send `game:input` with increasing `seq`; Slither uses `angle` in radians and `boost`. Inputs over 45 per second, stale sequences, non-finite angles and out of range movement are rejected. The server sends `game:snapshot` at 15 Hz with nearby snakes, a food delta, rank, alive count and a five-player leaderboard. The first snapshot after connection contains all nearby food; later snapshots carry changed food and removed IDs. `game:ended` carries a server computed result.

Slither ticks at 30 Hz independent of browser rendering. Food, movement, growth, collision and scores are computed on the game server. The browser still runs a separate practice simulation without multiplayer results. Per-room metrics track ticks, missed ticks, maximum tick duration, rejected inputs and snapshot bytes.

Territory Trails ticks at 20 Hz with 10 Hz snapshots. The server uses typed arrays for cell ownership and trails. A flood fill handles one completed capture per tick to bound work. Snapshots send a full map at admission and only changed cells in 16 by 16 chunks thereafter. Movement, elimination, respawn, capture and score calculations stay on the server. The browser uses original canvas graphics and sends direction inputs only.

Campus Chess validates moves and end conditions with [chess.js](https://github.com/jhlywa/chess.js), a headless TypeScript chess rules library. The server assigns colors from the admitted roster and validates turn order, promotion, clocks, resignation, draw offers and acceptance. Board snapshots follow moves and a one-second clock timer; there is no continuous simulation or snapshot loop. The browser displays the board and sends move requests. Each side has a five-minute blitz clock or ten-minute rapid clock.

Campus Tanks ticks at 30 Hz and sends 20 Hz snapshots. The server caps movement speed, checks tank and projectile collisions against the selected original Dust or Bunker map, applies damage, respawns destroyed tanks and scores eliminations. Team mode blocks friendly fire. The browser interpolates between snapshots and sends movement, aim and fire inputs; the server never accepts client damage or score claims.

## Remaining gates

Trusted transactional result persistence, connection routing to multiple owners, invitations, browser gameplay tests and load benchmarks are scheduled in [the Phase 3 plan](phase3-arcade.md). The game registry marks unfinished games Coming Soon.
