# Architecture status

Status labels describe evidence in this checkout; they are not roadmap promises.

## Domain map

| Domain | Status | Evidence |
| --- | --- | --- |
| Auth | verified (password signup/login and email code flow) | `apps/server/src/auth.ts`: signup, verification, recovery, session routes; `apps/server/src/index.ts`: JWT and socket checks |
| Profiles | verified (API and web profile pages) | `apps/server/src/profile.ts`, `apps/server/migrations/0004_profiles.sql`, `apps/web/src/components/profile/` |
| Communities | verified (API and web community pages) | `apps/server/src/community.ts`, `apps/server/src/services/communityService.ts`, `apps/server/migrations/0006_communities.sql` |
| Campus feed | verified locally (posts and comments) | `apps/server/src/posts.ts`, `apps/server/migrations/0007_social_posts.sql`, `apps/web/src/components/feed/FeedPage.tsx` |
| Discussion forums | verified locally (community-scoped posts) | Community pages use the same feed routes, membership checks, and post records |
| Tech Club | authenticated college discussion with member publishing and chat | [Tech Club permissions](docs/tech-club-permissions.md) |
| Campus highlights | authenticated feed summaries with existing content and visibility rules | `apps/server/src/campusHighlights.ts`, `apps/web/src/components/feed/CampusToday.tsx`, [API contract](docs/api.md#campus-highlights) |
| College Corner | verified locally | `apps/server/src/collegeCorner.ts`, `apps/server/migrations/0012_college_corner.sql`, `apps/web/src/components/corner/` |
| Confessions | verified locally | `apps/server/src/confessions.ts`, `apps/server/migrations/0011_confessions.sql`, `apps/web/src/components/confessions/` |
| Student discovery | verified locally | `apps/server/src/discovery.ts`, `apps/server/migrations/0013_discovery.sql`, `apps/web/src/components/discovery/` |
| Tech Hub | verified locally | `apps/server/src/techHub.ts`, `apps/server/migrations/0014_tech_hub.sql`, `apps/web/src/components/tech/` |
| Friendships | verified locally | `apps/server/src/socialGraph.ts`, `apps/server/migrations/0009_social_graph.sql`, `apps/web/src/components/friends/` |
| Conversations | verified locally | `apps/server/src/messaging.ts`, `apps/server/migrations/0010_messaging.sql`, `apps/web/src/components/messages/` |
| Gaming leaderboards | implemented | [Guild Arcade rankings](docs/gaming-rankings.md), trusted result aggregation and persisted Chess Elo |
| Academic leaderboards | implemented | [Verified academic rankings](docs/academic-rankings.md) with student consent and a college-wide Top 50 |
| Community reputation and achievements | implemented | [Stored contributions, approved grants, and shared flair](docs/reputation-achievements.md) |
| Gaming lobby | verified | `apps/server/src/index.ts`, `apps/server/src/services/roomService.ts` |
| Dedicated game server | verified locally for four game transports and simulations, two routed instances, and transactional result persistence | `apps/game-server/src/`, `apps/server/src/gameResults.ts`, `apps/server/migrations/0018_game_matches.sql` |
| Tournaments | implemented | [Scoped scheduling, individual and team registration, single-elimination brackets and trusted advancement](docs/tournaments.md) |

## Runtime and dependency direction

The [production operations guide](docs/production-operations.md) describes the deployment boundaries, private dependencies, room-owner routing, background work and telemetry. The [Phase 5 report](docs/phase5-production-readiness.md) records local verification and release limits.

**verified:** The API composition root in `apps/server/src/index.ts` constructs Fastify and Socket.IO, registers routes and handlers, and uses `db/clients.ts` plus `services/roomService.ts`. The room service uses Redis directly. The web client keeps HTTP, Socket.IO, and lobby state in `apps/web/src/services/`; React pages and components consume those services. The separate game server runs Slither simulation and Socket.IO game traffic; the Slither browser renders server snapshots.

There is no implemented Types → Config → Repo → Service → Runtime → UI stack or explicit provider seam. Database access is direct from the service and API composition root. The proposed provider seam and deeper layer boundaries are **provisional**. The enforced boundary check currently prevents direct source imports between the three app packages; it does not claim to validate an internal layer stack.

## Socket.IO contract

**verified:** No custom namespace is configured; handlers use the default namespace. Server-authenticated connections use `handshake.auth.token`.

| Direction | Events |
| --- | --- |
| Client → server | `room:subscribe` `{code}`, `room:unsubscribe` `{code}` |
| Server → client | `presence:update`, `room:created`, `room:removed`, `room:state`, `room:closed`, `match:starting` |

Messaging adds client events `conversation:subscribe`, `conversation:unsubscribe`, `message:send`, and `message:typing`, plus server events `message:new`, `message:typing`, and `message:presence`. See [messaging contract](docs/messaging.md).

Notifications use the same authenticated connection and per-user room. The server sends `notification:new` and `notification:count`; HTTP history remains authoritative. See [notification contract](docs/notifications.md).

The lobby coordinates rooms, readiness and handoff. Room admission checks the student session through an internal main-backend endpoint. The dedicated game server runs authoritative Slither simulation. The client sends sequenced inputs and renders bounded snapshots. See [game networking contract](docs/game-networking.md).

## Result trust and tournament isolation

**verified:** `/api/session/result` rejects browser submissions with HTTP 403. The game server computes results and submits them through the authenticated internal API. PostgreSQL stores match and participant rows transactionally with a digest for idempotency. `/api/matches` returns a student's own history. The Arcade rankings reuse completed results and update persisted Chess Elo within the result transaction.

The [tournament routes](docs/tournaments.md) support scoped scheduling and individual or team registration. A tournament fixture binds to the Arcade game session before launch. The same PostgreSQL transaction persists the trusted result and advances the bracket.

## Data ownership and migrations

**verified:** `apps/server/migrations/0000_baseline.sql` bootstraps `users`; later migrations and `apps/server/src/db/migrate.ts` add account, profile, and community data. `apps/server/src/auth.ts` owns account and session access. `apps/server/src/services/roomService.ts` owns room lifecycle operations and stores room, membership, presence, and matchmaking state in Redis. PostgreSQL access is created in `apps/server/src/db/clients.ts`.

Media authorization is enforced by `apps/server/src/media.ts` before provider access. `apps/server/src/services/mediaStorage.ts` supplies local and Google Cloud Storage providers, while `mediaCleanup.ts` retries object deletion from durable PostgreSQL jobs. Provider selection is configured at startup; no media URL bypasses the authenticated API.

The React shell loads social route components in separate chunks and catches render failures per route. The feed keeps a short query cache and cursor-based infinite loading. See [frontend integration](docs/frontend.md).
