# Phase 3 measured game load

Measured on 2026-12-26 with Docker Desktop on an AMD Ryzen 5 5600H (12 logical CPUs), 7.43 GiB host RAM. The test container reported no cgroup CPU or memory cap. Each test used one game server process, 40 simulated WebSocket clients per room, 10 inputs/second/client, and a four-second measurement window after connections settled. Clients and the server ran on the same Docker network. The benchmark is `apps/game-server/tests/load.mjs` and prints JSON for repeatable measurement. A run passes when all clients connect, all rooms remain active, reconnection succeeds, and missed ticks are at most 5% of ticks. These short runs do not establish sustained production capacity.

| Game | Rooms | Clients connected | CPU, one-core % | RSS MiB | Event-loop p99 ms | Missed / ticks | Mean snapshot bytes | Measured outbound Mbps | Result |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Slither | 1 | 40/40 | 32.3 | 115 | 29.2 | 0/152 | 8,438 | 39.0 | Pass |
| Slither | 2 | 80/80 | 58.7 | 165 | 31.6 | 0/313 | 8,421 | 77.4 | Pass |
| Slither | 3 | 120/120 | 77.7 | 191 | 52.2 | 2/464 | 8,367 | 115.6 | Pass |
| Slither | 5 | 200/200 | 111.8 | 202 | 61.7 | 83/761 | 8,358 | 168.9 | Fail: missed ticks |
| Slither | 10 | 400/400 | 116.0 | 234 | 99.7 | 1,062/1,374 | 6,784 | 187.4 | Fail: missed ticks |
| Slither | 20 | 590/800 | — | — | — | — | — | — | Fail: connection setup |
| Territory Trails | 1 | 40/40 | 15.5 | 110 | 18.2 | 0/102 | 6,054 | 15.6 | Pass |
| Territory Trails | 5 | 200/200 | 37.5 | 129 | 32.4 | 3/535 | 5,982 | 77.2 | Pass |
| Territory Trails | 10 | 400/400 | 71.9 | 200 | 61.9 | 17/1,163 | 5,914 | 153.2 | Pass |
| Territory Trails | 20 | 800/800 | 110.8 | 229 | 166.2 | 561/2,314 | 5,901 | 250.6 | Fail: missed ticks |

Two **simultaneous** three-room Slither test processes also passed: 240 clients total, each process with 120 connected clients, 3 missed ticks out of 474, about 83–85% of one CPU core, 178–180 MiB RSS, 8.35 KiB mean snapshots, and about 113 Mbps measured outbound each. This verifies multiple rooms in two processes on this machine, but the standalone harness uses a synthetic admission backend and does not benchmark the live Nginx/main-backend path.

Slither's 30 Hz simulation has a 33.3 ms tick budget. The three-room run had a 0.64 ms p95 simulation step and 2.58 ms maximum step; its 52 ms p99 event-loop lag reflects serialization, sending and other work outside the simulation step. Territory Trails uses 20 Hz simulation and 10 Hz snapshots; Slither uses 15 Hz snapshots. The highest snapshot was about 20 KiB for Slither and 72 KiB for the initial full-grid Territory Trails admission. Slither packets carry compact, sampled trail coordinates while collision detection retains the full body server-side. Reported latency p95 was 1–5 ms in passing runs, but it reflects same-host timing and is not an internet latency measurement. Reconnection passed in the four-second runs. A longer Slither run ended its matches before the window completed, so no sustained-load result is claimed.

The result pipeline was tested separately with a real PostgreSQL transaction that was rolled back after assertions; the benchmark's fake backend acknowledges results and does not measure database persistence throughput. Atomic allocation and two-owner routing have separate integration tests. The local `GAME_ROOM_CAPACITY` default is three; tune it per hardware and game mix after longer, geographically realistic tests. No 5-, 10-, or 20-room Slither capacity claim is supported by these measurements.

During another two-process, six-room Slither run, 45 gateway `/api/health` requests all returned HTTP 200. Their p95 response time was 30 ms versus 25 ms in a separate 45-request idle sample; the highest loaded response was 276 ms. The game processes stayed under the 5% missed-tick threshold but approached it (19/476 and 21/460). The health endpoint is a lightweight proxy/API check, not a social workload benchmark.

## Stabilization runs

One room per game, 40 simulated WebSocket clients, approximately 60 seconds
of measurement after connection setup. Docker Desktop used the Ryzen 5
5600H host above. Both rooms retained all client connections through the
measurement window and admitted a reconnect afterward.

| Game | Connected | Snapshot delay p95 | Event-loop p99 | Missed / recorded ticks | CPU, one-core % | RSS MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Slither | 40/40 | 1 ms | 28.93 ms | 5/1,826 | 28.42 | 129 |
| Territory Trails | 40/40 | 1 ms | 14.52 ms | 0/1,223 | 8.68 | 115 |

Slither steered clients away from the initial cluster to avoid an early
match finish. Two snakes remained alive at the end, so the measurement
establishes socket and snapshot load for 40 connected clients with
eliminations over time. Tick counters include the short warm-up. The delay
is measured between snapshot timestamps and receipt on the same host.

Use `LOAD_DURATION_MS=60000` with `apps/game-server/tests/load.mjs` to
repeat. The benchmark uses simulated admission. The authenticated arcade
integration test uses the gateway, Mailpit-verified accounts and real match
persistence separately.
