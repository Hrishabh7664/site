# ADR-006: Dedicated authoritative arcade server

Status: Accepted for Phase 3 (2026-12-26).

## Context

The existing lobby stores JSON rooms in Redis and hands Slither to a browser host. The host runs the simulation and distributes state over WebRTC or a Socket.IO relay. Room joins and quick match use separate Redis reads and writes, so concurrent joins can exceed capacity. The result route returns 501. The social backend also hosts lobby Socket.IO traffic.

## Decision

Use an independently deployable TypeScript game server with Socket.IO, while keeping the main backend as the authority for student sessions, lobby permissions and permanent results. Use a short lived, signed handoff issued by the main backend. A game server verifies the signature, session, room membership and its own room ownership before accepting a connection. Only server generated simulation results can reach the internal result API, authenticated by a separate internal secret.

Each game server has a unique identity and a Redis lease with capacity metadata. A room has one owner, selected when a match starts using an atomic Redis operation. The gateway routes clients to the owner; a client must reconnect if its server dies. The owner keeps active simulation in memory and sends bounded snapshots. Redis holds discovery, room ownership, matchmaking and lease metadata, never per tick state. PostgreSQL holds completed matches. On owner failure, the match is marked interrupted; seamless recovery is not promised.

Use WebSocket transport for game traffic, keeping the current Socket.IO client and HTTP lobby contracts. Browser rendering runs independently of simulation ticks. Shared room lifecycle and per game simulation modules sit behind one room interface. Chess uses events rather than a tick loop.

## Alternatives

Colyseus supplies [Redis backed presence and room discovery](https://docs.colyseus.io/scalability) and a [matchmaker](https://docs.colyseus.io/matchmaker), but adopting its client, room schema and seat reservation model would replace the existing Socket.IO handoff. A custom server keeps the current renderer and lobby integration. Socket.IO's [Redis adapter](https://socket.io/docs/v4/redis-adapter/) broadcasts across nodes but does not own rooms or provide connection state recovery; room ownership and leases are therefore explicit in this design.

## Consequences

The custom server requires explicit tests for atomic allocation, ownership, rate limits and failure cleanup. WebSocket only game traffic avoids polling affinity requirements. Before claiming scale, simulated client benchmarks must measure tick time, lag, memory and bandwidth on stated hardware. Existing lobby and social Socket.IO remain separate from game traffic.
