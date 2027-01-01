# Guild database

`apps/server/migrations/` is the authoritative schema history. `0000_baseline.sql` creates the legacy `users` base table on an empty PostgreSQL database. `0001_auth.sql` and `0002_unified_auth.sql` reconcile account and session columns. `0003_auth_security.sql` adds verification and recovery. `0004_profiles.sql` and `0005_academic_year.sql` add profile constraints. `0006_communities.sql` adds communities and membership constraints. The Compose `migrate` service applies these files before the API starts. The old `apps/server/src/db/schema.sql` is retained for historical reference and is no longer mounted by Compose.

`0006` seeds only functional campus, branch, and admission-year community defaults. Disposable test accounts are created by integration and browser tests, separately from production migrations. Academic memberships for verified or approved accounts are backfilled by `0006` and assigned on future verification.

Phase 2 adds `0007_social_posts.sql` for posts, anonymous author mappings, polls, ballots, comments, votes, saves, reports and identity review audits. `0008_media.sql` adds media assets and post attachments. Both are additive and preserve account IDs. The media bytes live in the separate `media-data` Compose volume.

`0009_social_graph.sql` adds friend requests, normalized friendships, blocks and user reports. It does not rewrite account or post records.

`0010_messaging.sql` adds direct and group conversations, membership and read state, messages, and message reports. It is additive; existing accounts and posts remain intact.

`0011_confessions.sql` adds the confession subtype and category constraint. Confession posts reuse anonymous author mappings, votes, comments, reports, and identity review audits from `0007`.

`0012_college_corner.sql` adds student concern type and status, plus official response records. It is additive and reuses the post interaction tables.

`0013_discovery.sql` adds opt-in discovery preferences. It does not alter existing profile data or consent defaults.

`0014_tech_hub.sql` seeds the technical community and adds structured Tech Hub post metadata. It grants Tech Hub administrator membership only to users already carrying the `tech_club_admin` role.

`0015_notifications.sql` adds recipient-owned notifications with a unique source key and per-type preferences. It is additive; existing accounts, posts, and conversations are retained.

`0016_media_cleanup.sql` adds durable object-deletion jobs. It does not modify stored media or account rows.

On December 23, 2026, an empty scratch database applied all seven migrations and produced `users`, `user_sessions`, `auth_challenges`, `communities`, and `community_memberships`. Re-running the migration image against the existing database was a no-op; its 26 accounts and six existing migration records remained. No volume was reset.

## Arcade ranking data

Migration `0033_gaming_rankings` adds the trusted-result view, a result revision and persisted Chess Elo. See [database and caching behavior](gaming-rankings.md#database-and-caching).

Migration `0036_academic_records` stores semester grades, reviews and student consent. Existing profile entries start pending and opt out by default. Campus Elite is computed from current eligible college-wide academic rankings.

## Phase 5 migration and cleanup

Migration `0043_cleanup_leases` adds a due time to the durable media cleanup queue and an index for expired student sessions. Queue workers claim rows in bounded batches with PostgreSQL row locks. Failed object deletion retries after backoff. The provider operation is idempotent and work is reclaimed when an interrupted lease expires.

The migration command uses a PostgreSQL session advisory lock. Run the one-time migration job ahead of the API and use the sequence in the [production operations guide](production-operations.md) to test backups and restores against fresh databases. A recovered database must carry its corresponding private media snapshot.
