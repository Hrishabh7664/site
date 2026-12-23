# Feature status

| Feature | Status | Evidence |
| --- | --- | --- |
| Password auth and unified arcade session | Implemented and API-tested | `apps/server/src/auth.ts`, `apps/server/tests/auth.integration.test.mjs` |
| Email ownership verification and recovery | Implemented and API-tested locally with Mailpit | `apps/server/migrations/0003_auth_security.sql`, `apps/server/src/services/mailer.ts` |
| Student profiles and private search | Implemented and API-tested | `apps/server/src/profile.ts`, `apps/server/tests/profile.integration.test.mjs`, `apps/web/src/components/profile/` |
| Avatar upload | Deferred; current avatar URL is read-only | `docs/profiles.md` |
| Communities | Planned for this phase; not yet implemented | No migration or route yet |
| Feed, messaging, tournaments, result persistence | Not implemented in this phase | No current routes or migrations |

Browser automation was unavailable during the initial auth and profile milestones; API tests and package builds are recorded separately. This table should be updated when live browser verification becomes available.
