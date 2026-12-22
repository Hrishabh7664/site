# Repository instructions

CampusVerse is a college social and gaming platform. This checkout currently implements the Campus Arcade lobby MVP; product descriptions outside the implemented lobby are provisional until verified in source, migrations, or tests.

## Layout

- `apps/server`: Fastify and Socket.IO backend; PostgreSQL/Redis clients and room service.
- `apps/web`: React/Vite campus shell and arcade lobby.
- `apps/games/slither`: standalone Slither client and host-authoritative game session.
- `infra`: local Nginx gateway; `docs`: architecture and agent guidance; `scripts`: repository checks.

## Commands (verified in manifests)

- Install: `npm ci --prefix apps/server`, `npm ci --prefix apps/web`, `npm ci --prefix apps/games/slither`.
- Dev: `npm --prefix apps/server run dev`, `npm --prefix apps/web run dev`, `npm --prefix apps/games/slither run dev`.
- Build: `npm --prefix apps/server run build`, `npm --prefix apps/web run build`, `npm --prefix apps/games/slither run build`.
- Docker Compose: `docker compose up -d --build --wait`.
- Lint and test: no `lint` or `test` script exists in the current package manifests. Do not invent one.

## Working agreements

- Read code, schemas, and tests before making claims. Label unverified plans provisional.
- Keep changes within the requested scope. Do not invent APIs, events, tables, config, or decisions.
- Do not run destructive database, Docker volume, or Git commands without explicit approval.
- Do not commit secrets or edit local Codex configuration and hooks.
- Keep social and tournament plans separate from the implemented arcade MVP.

## Read before coding

- [ARCHITECTURE.md](ARCHITECTURE.md)
- [PLANS.md](PLANS.md)
- [ADRs](docs/adr/README.md)
- [Quality score](docs/QUALITY_SCORE.md)
- [Tech debt tracker](docs/tech-debt-tracker.md)
- [Guardrail operator guide](docs/agent-guardrails.md)

## Done when

The relevant build passes, available lint is clean, relevant existing tests are green, and no new unverified claims were added. Record unavailable checks and existing failures.

Verify instruction loading with `codex --ask-for-approval never "Summarize the current instructions."`.
