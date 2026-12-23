# Feature status

| Feature | Status | Evidence |
| --- | --- | --- |
| Password auth and unified arcade session | Implemented and API-tested | `apps/server/src/auth.ts`, `apps/server/tests/auth.integration.test.mjs` |
| Email ownership verification and recovery | Implemented and API-tested locally with Mailpit | `apps/server/migrations/0003_auth_security.sql`, `apps/server/src/services/mailer.ts` |
| Student profiles and private search | Implemented and API-tested | `apps/server/src/profile.ts`, `apps/server/tests/profile.integration.test.mjs`, `apps/web/src/components/profile/` |
| Avatar upload | Deferred; current avatar URL is read-only | `docs/profiles.md` |
| Communities and membership | Implemented and API-tested; desktop and mobile browser-tested | `apps/server/migrations/0006_communities.sql`, `apps/server/src/community.ts`, `apps/server/tests/community.integration.test.mjs`, `apps/web/src/components/community/`, `apps/web/tests/e2e/foundation.spec.ts` |
| Feed, messaging, tournaments, result persistence | Not implemented in this phase | No current routes or migrations |

Signup, email verification, profile editing, student search, communities, and login are covered by desktop and mobile Playwright tests against local Docker Compose and Mailpit. Live production email delivery remains unverified.
