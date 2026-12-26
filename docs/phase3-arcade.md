# Phase 3 arcade implementation plan

Status: implementation in progress. The dedicated server foundation was committed as `2c4901d`; authoritative Slither as `65ba926`; Territory Trails as `983ca31`; Campus Chess as `03150b7`; Campus Tanks as `8973587`. Transactional results, invitations, history and two-instance routing are implemented but not yet committed as a milestone. Browser gameplay verification, restart regression and 40-client load testing remain open. Targets below require measured validation.

1. Shared foundation: independent game server, signed identity handoff, atomic room allocation, owner leases, capacity and routing, Socket.IO game contract, tests and Compose health checks.
2. Slither: migrate the existing renderer and gameplay to server simulation, input validation, 30 Hz ticks, bounded snapshots, score and end state.
3. Paper.io style territory: typed grid, authoritative capture/collision, changed cell snapshots, original visuals.
4. Chess: server validated legal moves, clocks, results and reconnection.
5. Tanks: original maps and assets, authoritative movement and projectiles, team and solo scoring.
6. Results and coordination: transactional match records, internal authentication and idempotency, history, invitations, server draining and failure cleanup.
7. Benchmarks: 40 clients per room, then 5, 10 and if hardware permits 20 rooms. Record hardware, CPU, RAM, event loop lag, tick times, missed ticks, snapshot bytes, bandwidth, latency, reconnect and persistence.

The main backend continues to own student identity, profile and social APIs. No database volume reset is required. See [ADR-006](adr/006-authoritative-arcade.md) for the networking decision. A failed owner interrupts active matches until recovery is designed and tested.
