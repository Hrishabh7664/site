# Guild Phase 5 production readiness

Baseline `2711d9642f656cf324cff64da776ab18a3b509fd`. Changes are on `feat/phase5`. This report describes local evidence. Managed-service, college policy and release-gate requirements are listed separately.

## Feature and route audit

Run `node scripts/feature-inventory.mjs` for literal frontend routes in the app shell and administration entry point, 185 HTTP route declarations, 45 socket event bindings across backend source folders, source lines and the 44 chronological SQL migrations. The inventory checks the migration journal against the SQL directory. Read the linked component and API documentation for feature-specific contracts.

| Area | Implementation and status | Coverage and limits |
| --- | --- | --- |
| Registration, verification, refresh, logout and recovery | Implemented | Real PostgreSQL sessions and Mailpit verification in isolated tests. Retrieve production SMTP and confirm receipt with the college's authorized recipient during deployment. |
| Profiles, Campus Head, discovery and friendships | Implemented | Backend access, blocking, privacy, eligibility and the profile export have targeted tests. Avatar editing remains deferred. |
| Feed, threads, polls, media, confessions and College Corner | Implemented | Real CRUD, privacy and anonymous moderation paths are covered in the API suite. Malware scanning and managed media storage need deployment verification. |
| Communities and Tech Club | Implemented | Public reading, member writing, backend restrictions, chat access and admin deletion have integration coverage. |
| Personal messaging, requests and notifications | Implemented | Real requests, membership, attachments and group notifications have regression coverage. Socket events now validate payloads and sanitize error acknowledgements. |
| Campus highlights | Implemented | Uses backend content and permitted communities. Mobile preview reserves loading space to reduce accidental navigation during load. |
| Arcade, rooms and match history | Implemented | Four authoritative games, trusted results, two-owner allocation and reconnection tests. The Arcade now links to the live Campus Feed. |
| Slither, Territory Trails, Chess, Tanks | Implemented | Browser UI and authenticated multiplayer workflows are covered by separate suites. The load section defines measured limits for Slither and Territory Trails. |
| Mini Militia-style game | Intentionally deferred | Only the Coming Soon entry is present. |
| Gaming and academic rankings, reputation and achievements | Implemented | Idempotent gaming updates, scoped filters and academic verification/consent are covered in tests. Actual academic data depends on an approved college process and records. |
| Tournaments | Implemented | Registration, invitations, byes, brackets and matches have integration coverage. The browser suite covers a final driven by an authenticated authoritative Chess match. |
| Guild Master and moderation | Implemented | Dedicated authentication, permission checks, scoped reports, revocations, appeals and permanent deletion have regression coverage. Existing fixture-based UI tests are separate from live API tests. |

## Security and operational changes

- Production rejects placeholder or reused application secrets, HTTP origins and development email mode. The API rejects foreign browser origins for mutations. Socket.IO also enforces the configured production origin.
- The gateway overwrites client forwarding headers and hides internal API paths. The production gateway enforces a content security policy, frame denial, MIME sniffing protection and a restrictive browser permissions policy.
- API request logs carry generated correlation IDs, route templates, status and duration. HTTP and socket failures expose stable error responses without raw database errors. Private metrics require internal authentication.
- Administrative suspension, banning and session revocation now signal active authoritative game servers in addition to the lobby. Existing sockets in a removed group membership leave the conversation room. PostgreSQL remains authoritative for subsequent admission.
- The dependency audit found high-severity advisories affecting three lockfiles. The patched version resolved all findings in the five npm audits. Hosted image scans initially flagged BusyBox and the npm toolchain in base layers. The updated images apply Alpine security patches during production builds and remove npm from the API and game runtime. All four patched images passed the hosted high/critical scan. [WebSocket decompression advisory](https://github.com/advisories/GHSA-8862-65x6-997w) · [WebSocket frame parsing advisory](https://github.com/advisories/GHSA-25qv-j4h4-x525)
- The profile export is authenticated, private, bounded and excludes other participants' messages and credentials. The media queue now leases work across app instances, retries with backoff and handles duplicate deletes. Session cleanup preserves active sessions and runs only after a 30-day post-expiry period.

## Docker and delivery

Use [development setup](development.md) for an independent watch stack, disposable Mailpit accounts and isolated test commands. Use [production operations](production-operations.md) for non-root runtime images, managed PostgreSQL and Redis, backup procedures, metrics, TLS edge requirements and retention approvals. The production smoke drill built and started the gateway, web, API and both game servers, ran the migration job twice and restored a custom-format backup to a fresh database. It also checked origin rejection, private metrics and non-root runtime IDs.

The GitHub release workflow passed API, game, Arcade and browser integration, startup and restore, dependency auditing, and all four production image scans. The guardrails workflow passed ESLint, TypeScript builds, migration inventory validation, dependency direction and simulation tests. [Release checks](https://github.com/Hrishabh7664/site/actions/runs/53100317702) · [Guardrails](https://github.com/Hrishabh7664/site/actions/runs/53100317670)

## Verification results

- The final hosted API run passed 40 tests. Its five Arcade cases are gated in that suite and passed in the dedicated authenticated Arcade suite. The new result test verified that a lost owner interrupts the match without awarding a win and clears Redis lobby references. The game suite passed 26 tests, including routing to the correct owner, closing sessions across owners and graceful draining. The Arcade suite used isolated accounts registered through Mailpit and persisted authoritative results for all four games.
- Desktop and mobile Edge runs covered the Guild Master dashboard, social actions, Chess, Tanks and tournament advancement. Targeted reruns covered the Campus Today mobile disclosure, group composer, notifications and profile data download after corrections. A missed initial Chess handoff was reproduced with two real verified accounts by dropping one lobby event. The final test makes both guest lobby transports unavailable and verifies recovery through the authenticated API while playing on the authoritative server. It passed once in Edge and twice in Chromium. The suite includes device layout and controlled failure fixtures alongside authenticated tests.
- The final hosted Chromium run passed 51 desktop and 45 mobile tests, with six mobile skips for cases assigned to the desktop run. Its landing page delivered 228,117 decoded JavaScript bytes and loaded no game bundle when opening the authenticated feed. DOMContentLoaded was 68 ms on desktop and 69 ms at 390 px on that runner. Isolated local samples were 287–453 ms on desktop and 314–435 ms at 390 px. These are single-navigation measurements without network shaping. Route timing, long-list rendering and image behavior at college-scale volumes are unmeasured.
- The primary site's existing 129 accounts, 175 posts, 60 messages and 18 matches remained present after applying the additive migration. The smoke test passed on `http://localhost:8080`. The local recent-feed index probe used `posts_recent_idx` and returned 20 rows in 2.16 ms on that dataset. The Redis process used 1.40 MiB with 7,667 lifetime keyspace hits and 68,903 misses at sample time. The counters cover all Redis workloads and cannot be attributed to leaderboard caches.
- The primary database recorded `0043_cleanup_leases` and had all 43 post-baseline journal entries. It already had the legacy users table and `pgcrypto` extension, so its older journal predates the `0000_baseline` entry. A fresh restore had all 44 entries.
- The isolated development stack verified two disposable students through Mailpit. On Docker Desktop for Windows, a change to bind-mounted source triggered the Vite update and both API and game-process restarts. Health recovered after the changes.
- A guarded Codex CLI instruction-loading check could not run because the CLI lacked a sign-in. Repository instructions and referenced documents were read inside the workspace.

## Multiplayer benchmark

Docker Desktop reported an AMD Ryzen 5 5600H with 12 logical CPUs and 7.98 GB available to the Linux VM. The synthetic clients and authoritative servers used the same host. Builds and browser tests overlapped part of the matrix. The matrix uses 40 connected clients per room, a 30-second single-room target and 12-second multi-room windows. Socket latency below means server timestamp to receipt on a local client. Bandwidth is aggregate received traffic, and CPU is a percentage of one logical core.

| Game | Rooms requested | Clients connected | Missed ticks | Snapshot latency p95 | RSS | Bandwidth | Outcome |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Slither | 1 | 40/40 | — | 19 ms | 114 MiB | 9.58 Mbps | Round ended before 30 seconds. Final room counters were unavailable. |
| Slither | 5 | 200/200 | 1,612 | 57 ms | 136 MiB | 80.26 Mbps | Reconnected. Missed the 5% threshold. |
| Slither | 10 | 351/400 | — | — | — | — | Connections did not complete before the deadline. |
| Slither | 20 | 380/800 | — | — | — | — | Connections did not complete before the deadline. |
| Territory Trails | 1 | 40/40 | 3 | 10 ms | 112 MiB | 15.01 Mbps | Passed 30 seconds and reconnected. |
| Territory Trails | 5 | 200/200 | 17 | 3 ms | 136 MiB | 75.99 Mbps | Passed and reconnected. |
| Territory Trails | 10 | 400/400 | 182 | 6 ms | 215 MiB | 143.92 Mbps | Reconnected. Missed the 5% threshold. |
| Territory Trails | 20 | 796/800 | — | — | — | — | Connections did not complete before the deadline. |

In the two-instance Slither run, both owners hosted 40 clients each for 12 seconds. Both reconnected and reported zero missed ticks, 2–3 ms snapshot latency p95, 113 MiB RSS per owner and 44.40–45.15 Mbps per owner. Tick duration p95 was 0.23–0.24 ms. Each used 23.1–23.5% of a logical core with 9.09–9.23 kB average snapshot payloads. The two-instance Territory Trails run also passed with 40 clients per owner, one combined missed tick, 2–3 ms snapshot latency p95, and 113–115 MiB RSS per owner.

The public games API returned no errors during the measured windows. At five Slither rooms its p95 rose from 51.73 to 93.11 ms. At five Territory Trails rooms its p95 was 5.37 ms during load, compared with 13.38 ms before load. A verified-session `/api/posts` probe on a small isolated database separately passed with zero errors. With one Slither room, feed p95 was 37.89 ms before and 40.06 ms during load, with zero missed game ticks. With five Territory Trails rooms, feed p95 was 55.44 ms before and 42.93 ms during load, with three missed game ticks. Both runs admitted every client and reconnected.

These measurements support a provisional local test limit of one 40-player Slither room per owner for short runs and five 40-player Territory Trails rooms per owner for short runs. Long-running Slither capacity and production capacity still need measurement. Simulated sessions use real game sockets with a fixture admission service. The separate authenticated Arcade suite verifies actual API admission and match persistence.

## Delivered commits

| Commit | Work |
| --- | --- |
| `d06a0a6e3d1c4ffb6645d456b9f202e8b4e5457f` | Runtime hardening, production Compose and restore drill |
| `b9e28cb9092a4d9f8e6c71731044102763865bcd` | Development stack, quality checks and dependency fixes |
| `a0a32a947dcb67b72b914a37b7ca35714db8937c` | Privacy export, reliable media cleanup and socket authorization |
| `fa1e6c294a18ab57ecdda96570b4f6b60b27a4ee` | Browser regressions, bundle and snapshot work, CI |
| `3c48c0bbc92987a8b79d92d0b834a2374ddd96ff` | Failed-room reconciliation and authenticated feed benchmarks |
| `ea07e19c67fc1764555fde44c14b3fc866f74515` | Patched base packages and removed npm from the production runtime |
| `5896f53b11a1b87c5d006f8fc425fe5eb9f28b85` | Recovered missed Chess handoffs for ready guests |
| `af2d2f5097c8368b58f0d9346a9952a93033880e` | Verified development watchers on Docker Desktop for Windows |
| `0606cfe970a500dbb5cc051fc23d5b1904f60aa2` | Sanitized unexpected lobby errors and verified Chess handoff recovery across transports |

## Remaining deployment prerequisites

- Verify the real HTTPS edge, trusted client IP behavior, browser headers and managed PostgreSQL/Redis connectivity in the target private network.
- Obtain college authorization for permitted domains, privacy and retention rules, academic verification and sender configuration. Exercise real SMTP delivery, managed media access and malware scanning before enabling public uploads.
- Rehearse managed backup recovery including object storage, record recovery time and verify least-privilege identities.
- Keep production room limits within tested hardware limits. A game owner crash interrupts its in-memory matches. Restart and recovery use durable records and owner expiry. Seamless active-state recovery is deferred.
- Shared contracts are covered by boundary schemas and integration tests. HTTP client and game DTO definitions still span app packages. Full runtime contract generation, browser rendering measurements on a large dataset, production SQL profiling and cache hit rates remain follow-up work.
