# Current plan

## Current phase and acceptance gate

**Current phase:** Phase 4, competitive play and campus engagement. Guild has four authoritative multiplayer games, trusted match history, a Guild Master portal, social feeds and messaging. The audit found tournament scheduling and enrollment, self-reported SGPA, existing flair fields and a private Tech Club. These features are the starting point for the Phase 4 changes.

**Release status:** Phase 4 is integrated into the primary `site` Compose project. Official academic rankings require authorized college records and student consent. The release was verified with disposable accounts and an isolated Mailpit instance. Phase 5 requires a separate request.

## Ordered work

1. Add [Arcade rankings and Chess Elo](docs/gaming-rankings.md) to trusted match records.
2. Extend tournament enrollment into scoped competitions, scheduling and authoritative single-elimination brackets.
3. Add verified academic records with consent and official rankings.
4. Add community reputation and centrally managed achievements.
5. Complete Guild Master authorization, moderation and the public-read Tech Club permissions.
6. Add message requests, discovery protections and homepage engagement.
7. Verify migration, API and authenticated desktop/mobile behavior for each milestone before releasing it.

## Out of scope this session

- Phase 5.
- College records and any external authorization needed to validate them.

## Decision log

See [ADR index](docs/adr/README.md). Proposed decisions are not implementation authorization.

## How to resume

Read `AGENTS.md`, then this file, `ARCHITECTURE.md`, the relevant ADRs, and the source files linked from the architecture map. Verify status again before acting; treat README-only claims as provisional.
