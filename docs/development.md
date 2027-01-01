# Guild development

Install Docker with current Compose v2 and Node.js 22. Start the watch stack in its own project. It uses a fresh PostgreSQL volume, Redis, local media and Mailpit.

```sh
docker compose --env-file .env.example -p guild-dev -f docker-compose.yml -f compose.development.yml up -d --build --wait
```

Open <http://localhost:8180> and use <http://localhost:8125> for Mailpit. Vite watches web and Slither sources. The API and both game workers restart when their source files change. The watch stack polls bind-mounted files to detect changes on Docker Desktop for Windows. Rebuild after changing a package manifest or adding a migration. The local primary project uses its existing `.env` and remains available at <http://localhost:8080>.

Set `GUILD_DEV_SEED_PASSWORD` in your terminal to a password of at least 16 characters, then run `node scripts/seed-development.mjs`. The script creates two disposable `guild.test` students through registration and Mailpit verification and prints their addresses. Sign in using the password you set. This intentionally uses local synthetic addresses and writes to the development project.

Apply new migrations and recreate the affected application services with the same `up -d --build --wait` command. The migration job takes a PostgreSQL advisory lock and can be rerun. To stop development without removing data, use the same Compose flags and `down`. If you explicitly want a fresh development database, confirm `docker compose -p guild-dev ps` lists only your disposable project, then run the command below. The primary `site` project and managed production databases have separate lifecycles.

```sh
docker compose --env-file .env.example -p guild-dev -f docker-compose.yml -f compose.development.yml down --volumes
```

## Checks

```sh
npm ci
npm ci --prefix apps/server
npm ci --prefix apps/web
npm ci --prefix apps/game-server
npm ci --prefix apps/games/slither
npm run lint
npm run check:architecture
node scripts/run-compose-tests.mjs api
node scripts/run-compose-tests.mjs game
node scripts/run-compose-tests.mjs arcade
node scripts/run-compose-tests.mjs browser
node scripts/run-compose-tests.mjs load
node scripts/smoke-production.mjs
```

The browser runner defaults to Microsoft Edge. To use Playwright Chromium, install it with `npm --prefix apps/web exec -- playwright install chromium` and set `PLAYWRIGHT_CHANNEL=chromium`. The integration runner creates a random project with a separate PostgreSQL database, Redis, Mailpit and generated credentials. Temporary services are removed when the run ends.
