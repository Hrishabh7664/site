# Current plan

## Current phase and acceptance gate

**Verified phase:** Account signup/login and arcade lobby MVP with host-authoritative Slither handoff. Current gate: college-format email/password signup or login → session → presence → public/private room create or join → ready → host start → Slither handoff. A persisted result and leaderboard are not in this gate: `/api/session/result` returns 501.

## Ordered work

1. Keep the implemented lobby flow buildable. **Done when:** server, web, and Slither package builds pass.
2. Document implemented contracts and known gaps. **Done when:** endpoint, event, schema, and trust claims link to current source or are labeled provisional.
3. Verify documented instruction and safety rules. **Done when:** available rules and link checks pass, and unavailable tools are reported.
4. Plan product domains only after an implementation decision is recorded. **Done when:** an accepted ADR and scoped acceptance criteria exist before implementation.

## Out of scope this session

- Social feeds, forums, confessions, College Corner, friendships, conversations, and leaderboards.
- Email ownership or OTP verification.
- Tournament behavior, result persistence, game scoring validation, and product feature changes.
- Pushing the branch or modifying application code.

## Decision log

See [ADR index](docs/adr/README.md). Proposed decisions are not implementation authorization.

## How to resume

Read `AGENTS.md`, then this file, `ARCHITECTURE.md`, the relevant ADRs, and the source files linked from the architecture map. Verify status again before acting; treat README-only claims as provisional.
