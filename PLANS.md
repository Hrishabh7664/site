# Current plan

## Current phase and acceptance gate

**Verified phase:** Phase 1 foundation on `feat/phase1-foundation`: email code verification and recovery, profiles, communities, and the existing arcade lobby. The current gate is signup, mailbox verification, session, profile and community access, then arcade room handoff. Existing password accounts have legacy access approval; production admission policy must review them. Results and leaderboards remain out of scope: `/api/session/result` returns 501.

## Ordered work

1. Keep the implemented lobby flow buildable. **Done when:** server, web, and Slither package builds pass.
2. Document implemented contracts and known gaps. **Done when:** endpoint, event, schema, and trust claims link to current source or are labeled provisional.
3. Verify documented instruction and safety rules. **Done when:** available rules and link checks pass, and unavailable tools are reported.
4. Plan product domains only after an implementation decision is recorded. **Done when:** an accepted ADR and scoped acceptance criteria exist before implementation.

## Out of scope this session

- Social feeds, forums, confessions, College Corner, friendships, conversations, and leaderboards.
- Tournament behavior, result persistence, game scoring validation, and new games.
- Public deployment and production admission of unverified historical accounts.

## Decision log

See [ADR index](docs/adr/README.md). Proposed decisions are not implementation authorization.

## How to resume

Read `AGENTS.md`, then this file, `ARCHITECTURE.md`, the relevant ADRs, and the source files linked from the architecture map. Verify status again before acting; treat README-only claims as provisional.
