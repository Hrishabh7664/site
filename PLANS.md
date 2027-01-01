# Current plan

## Current phase and acceptance gate

**Current gate:** Consolidate the verified Phase 5 implementation into `develop` and `main`. Guild has four authoritative multiplayer games, trusted match history, a Guild Master portal, social feeds and messaging. Phase 5 adds release checks, separate Compose configurations, data export and deployment verification.

**Release evidence:** See the [branch audit](docs/phase5-branch-consolidation.md) and [Phase 5 readiness report](docs/phase5-production-readiness.md). Official academic rankings require authorized college records and student consent.

## Phase 4 work incorporated in the release

1. Add [Arcade rankings and Chess Elo](docs/gaming-rankings.md) to trusted match records.
2. Extend tournament enrollment into scoped competitions, scheduling and authoritative single-elimination brackets.
3. Add verified academic records with consent and official rankings.
4. Add community reputation and centrally managed achievements.
5. Complete Guild Master authorization, moderation and the public-read Tech Club permissions.
6. Add message requests, discovery protections and homepage engagement.
7. Verify migration, API and authenticated desktop/mobile behavior for each milestone before releasing it.

## Out of scope this session

- Phase 6 and cloud infrastructure provisioning.
- College records and any external authorization needed to validate them.

## Decision log

See [ADR index](docs/adr/README.md). Proposed decisions are not implementation authorization.

## How to resume

Read `AGENTS.md`, then this file, `ARCHITECTURE.md`, the relevant ADRs, and the source files linked from the architecture map. Verify status again before acting; treat README-only claims as provisional.
