# Arcade networking contract

Slither, Territory Trails, Campus Chess and Campus Tanks share the same game-server process and admission protocol. The `site` Compose project runs two instances of this server. Each active room has one owner. See [measured load results](phase3-load-report.md) for short 40-player-room tests and their limits.

## Ownership and admission

The lobby uses the existing student JWT and session records. `POST /api/rooms/:code/start` atomically reserves capacity on a registered server in Redis and returns a `server_authoritative` handoff with `sessionId`, `roomCode`, roster and `/game/<owner>/socket.io` path. Redis stores a single `game:session:<sessionId>:owner` containing a server identity and unique process boot ID, plus an expiring handoff. The game server calls `POST /api/internal/game/admit` with the student's bearer token and `x-game-internal-secret`. The main backend checks the active session and roster. The game server checks the process owner again. Nginx denies external `/api/internal/` requests.

The local gateway routes `/game/local-1/socket.io/` and `/game/local-2/socket.io/` to two independent processes. Nginx resolves Docker service names at request time so recreating a backend, frontend or game server container does not require a gateway restart. The allocator prefers the least loaded available process and an atomic Redis script enforces capacity. Each process holds multiple rooms. A crashed process loses its in-memory matches; a new boot ID prevents a restart from adopting them. The main backend marks them interrupted after lease expiry. This is interruption detection, not state recovery.

## Events

The authenticated `GET /api/presence` response and `presence:update` Socket.IO event report distinct verified students online, distinct students in the Arcade, connected match players, active room count, active match count, and distinct players per game. The lobby emits `arcade:enter` and `arcade:leave` on its existing authenticated socket. Multiple tabs for one student count once. The main backend removes disconnected lobby sockets and clears its process-owned presence sets on restart. Game servers publish connected players with a 15-second Redis lease and process boot ID; an expired or replaced server lease is excluded. Counts are snapshots, so they can lag by a heartbeat. The client displays an unavailable marker while disconnected or before the first snapshot.

Game Socket.IO uses WebSocket transport only and `handshake.auth` of `{token,sessionId}`. Clients send `game:input` with increasing `seq`; Slither uses `angle` in radians and `boost`. Inputs over 45 per second, stale sequences, non-finite angles and out of range movement are rejected. The server sends `game:snapshot` at 15 Hz with nearby snakes, a food delta, rank, alive count and a five-player leaderboard. Snake bodies use compact coordinate arrays with sampled render points; collision uses the full server-side trail. The first snapshot after connection contains all nearby food; later snapshots carry changed food and removed IDs. `game:ended` carries a server computed result.

Slither ticks at 30 Hz independent of browser rendering. Food, movement, growth, collision and scores are computed on the game server. The browser still runs a separate practice simulation without multiplayer results. Per-room metrics track ticks, missed ticks, maximum tick duration, rejected inputs and snapshot bytes.

Territory Trails ticks at 20 Hz with 10 Hz snapshots. The server uses typed arrays for cell ownership and trails. A flood fill handles one completed capture per tick to bound work. Snapshots send a full map at admission and only changed cells in 16 by 16 chunks thereafter. Movement, elimination, respawn, capture and score calculations stay on the server. The browser uses original canvas graphics and sends direction inputs only.

Campus Chess uses chess.js to enforce legal moves, assigns colors from the admitted roster, and handles promotion, draw offers, resignation, and clocks on the server. Blitz gives each player three minutes and Rapid gives each player ten. Only the active clock runs. Reconnecting preserves the clock, and results include the selected time control. [chess.js](https://github.com/jhlywa/chess.js)

Campus Tanks ticks at 30 Hz and sends 20 Hz snapshots. Two to four players compete over three rounds on Dust or Bunker. One fire input launches a shell and dashes in the server-controlled direction. The server checks collisions, tracks ammunition and obstacles, and awards a point to the last surviving tank in each round. The browser interpolates snapshots. Empty rooms suspend gameplay and are released after three seconds, with the match recorded as abandoned.

## Remaining gates

`POST /api/internal/game/result` accepts only the shared internal secret and the match's assigned server ID. The main backend validates the game, roster, ranking and timestamps, then updates match and participant rows in one PostgreSQL transaction. Duplicate identical results are idempotent; conflicting results are rejected. Clients cannot submit results through `/api/session/result`. Failed internal submissions stay in Redis for retry. `GET /api/matches` returns only the requesting student's match history. Friend and group invitations reuse the authenticated messaging service's `game_invite` messages, with a join link that uses the room code.

Desktop/mobile launch tests cover all four clients, and authenticated browser tests cover Chess and Tanks. Mini Militia style gameplay remains Coming Soon. The gateway routes the two named local instances and would need configuration for additional public instances. `/metrics` stays internal. [Phase 3 status](phase3-arcade.md)
