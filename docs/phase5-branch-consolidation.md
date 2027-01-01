# Guild branch consolidation before Phase 6

The fetched `main` and `develop` both started at `2711d9642f656cf324cff64da776ab18a3b509fd`. The Phase 5 release candidate was `747995edb8fded7600c025bb21ed24212b3dc527`, ten commits ahead of both. The older local `main` and `develop` were two commits behind their remote counterparts. Both promotions use fast-forwards so the existing history remains reachable.

## Branch audit

The counts show commits unique to the fetched branch compared with the original `main` and `develop`, which had identical history.

| Branch | Head | Branch-only commits | Disposition |
| --- | --- | ---: | --- |
| `origin/main` | `2711d96` | 0 | Release baseline |
| `origin/develop` | `2711d96` | 0 | Integration baseline |
| `origin/feat/phase5` | `747995e` | 10 | Promoted |
| `origin/feat/phase4` | `2711d96` | 0 | Already included |
| `origin/feat/campus-head-accounts` | `c05c9cf` | 0 | Already included |
| `origin/feat/guild-master-admin` | `ed84af8` | 0 | Already included |
| `origin/feat/phase1-foundation` | `0bbce21` | 0 | Already included |
| `origin/feat/phase2-profiles` | `2d071c2` | 0 | Already included |
| `origin/feat/phase2-social` | `d6a6c59` | 0 | Already included |
| `origin/integration/guild-phase3-20261227` | `7ff1d62` | 0 | Already included |
| `origin/chore/agent-guardrails` | `97501a8` | 0 | Already included |
| `origin/games` | `0828d3c` | 0 | Already included |
| `origin/backup/main-pre-guild-20261227` | `2d071c2` | 0 | Historical backup retained |
| `origin/priyanshu` | `a41c596` | 7 | Divergent historical branch retained |
| `feat/phase2-profiles-feed` (local only) | `97501a8` | 0 | Already included |

The stale local `priyanshu` ref at `2fcbbf6` was already an ancestor of the release. All other local feature heads either matched their remote heads or were already ancestors. The divergent remote contained four merge commits and three distinct changes. `142df1b` and `e1e2dc4` contain the old Chess server and lobby wiring. Guild already ships Chess through its authoritative game server. `613baee` contains an alternate platform backend with a conflicting initial schema, older auth and profile routes, and a result endpoint that accepts scores from the room host. Current Guild uses its own verified account flows, campus APIs and server-only match results. The old API and UI variants stay on the historical branch. No release change required cherry-picking from that branch.

## Changes promoted

Phase 5 adds the separate development and production Compose configurations, deployment and restore checks, runtime and dependency hardening, authenticated data export, media cleanup leases, expired-session retention, and socket access fixes. It adds Chrome and desktop/mobile regression coverage, improves Slither snapshot reuse, recovers missing Chess handoffs and reconciles failed game owners. See the [Phase 5 readiness report](phase5-production-readiness.md) for individual commits, load results and deployment prerequisites.

## Migration and local site verification

- The migration rehearsal started with the exact 43-entry journal from the fetched `main`. Applying the consolidated migrations added `0043_cleanup_leases`. A second run added no entries. The existing migration hashes, fixture accounts, sessions, posts, messages, matches and pending media jobs matched before and after. Both new indexes were present.
- An independent production Compose smoke test started from an empty PostgreSQL database and restored a backup with all 44 journal entries.
- The primary `site` stack passed its read-only smoke test at `http://localhost:8080`. Counts before and after the rebuild were 129 accounts, 175 posts, 60 messages and 18 matches. Both migration indexes were present, and `site_postgres-data` and `site_media-data` remained attached. The primary database already had the objects created by `0000_baseline`, and its historical journal contains the 43 post-baseline entries.

## Test results

- ESLint, dependency direction, migration inventory and the server, game server, web and Slither builds passed.
- The isolated API suite passed 40 tests. The five cases gated in that suite passed in the separate authenticated Arcade suite.
- The isolated game suite passed 26 tests.
- The final authenticated Chromium verification passed 51 desktop and 45 mobile tests. Six desktop-led cases opened both desktop and mobile browser contexts and were skipped in the mobile project. A fresh mobile run cleared the Ready Room timeout seen in an interrupted run.
- A previous hosted Tanks run hit the round time limit while the test aimed using a fixed timing offset. Commit `db49d4bf72be60311f1ea98751a0ec592f16e910` uses the authoritative shot angle to adjust that offset and keeps the round, score and match-history assertions. The revised test passed in the complete desktop suite and in a fresh targeted run. Guild gameplay code stayed the same during consolidation.
- The repository instructions were read. The separate Codex CLI instruction check required a sign-in.

## Promotion

Both release branches share the commit that adds this report. Local `develop` fast-forwarded through the Phase 5 candidate, and local `main` fast-forwarded to the verified `develop`. The two refs were pushed atomically. The existing feature and backup branches retain their original histories.
