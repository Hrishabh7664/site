# Local Phase 1 development

Copy `.env.example` to `.env` and set `COLLEGE_EMAIL_DOMAINS` to a domain authorized for your local test addresses. Set non-default secrets for any shared deployment. Local Mailpit receives verification and recovery email at <http://localhost:8025>. Start the stack with `docker compose up -d --build --wait`; the app is at <http://localhost:8080>. The `migrate` service runs before the server.

Build the three packages with `npm --prefix apps/server run build`, `npm --prefix apps/web run build`, and `npm --prefix apps/games/slither run build`. Set `TEST_COLLEGE_DOMAIN`, `TEST_PROFILE_EMAIL`, `TEST_PROFILE_PASSWORD`, `TEST_SECOND_EMAIL`, and `TEST_SECOND_PASSWORD` to two verified local accounts before running `npm --prefix apps/server run test:integration`. Browser tests use Mailpit and create disposable accounts: set `TEST_COLLEGE_DOMAIN` and run `npm --prefix apps/web run test:e2e`. These browser tests use an installed Microsoft Edge browser and run at desktop and 390px widths.

Tests write disposable accounts and custom communities to the local development database. They do not reset the volume. Production SMTP host, credentials, sender identity, and the college domain must be configured and verified by the operator before deployment. Avatar upload is deferred; the current profile displays an existing avatar URL.
