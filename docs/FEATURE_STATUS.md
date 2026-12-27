# Feature status

| Feature | Status | Evidence |
| --- | --- | --- |
| Password auth and unified arcade session | Implemented and API-tested | `apps/server/src/auth.ts`, `apps/server/tests/auth.integration.test.mjs` |
| Email ownership verification and recovery | Implemented and API-tested locally with Mailpit | `apps/server/migrations/0003_auth_security.sql`, `apps/server/src/services/mailer.ts` |
| Student profiles and private search | Implemented and API-tested | `apps/server/src/profile.ts`, `apps/server/tests/profile.integration.test.mjs`, `apps/web/src/components/profile/` |
| Avatar upload | Deferred; current avatar URL is read-only | `docs/profiles.md` |
| Communities and membership | Academic defaults private; branch, calculated year and student-entered division membership; database integration tested. Existing authenticated API fixtures remain required for full route regression. | `apps/server/migrations/0021_academic_community_privacy.sql`, `apps/server/migrations/0022_academic_memberships.sql`, `apps/server/src/community.ts`, `apps/server/tests/academicCommunities.integration.test.mjs` |
| Campus feed and community discussions | Implemented locally; API and browser tests | `apps/server/src/posts.ts`, `apps/server/tests/posts.integration.test.mjs`, `apps/web/src/components/feed/FeedPage.tsx` |
| Post attachments | Local Compose storage, authenticated downloads, GCS provider compatibility, and durable cleanup jobs implemented; live GCS deployment unverified | `apps/server/src/media.ts`, `apps/server/src/services/mediaStorage.ts`, `apps/server/src/services/mediaCleanup.ts`, `docs/media.md` |
| Friends, requests, blocks, reports | Implemented locally; API and desktop/mobile browser-tested | `apps/server/src/socialGraph.ts`, `apps/server/tests/socialGraph.integration.test.mjs`, `apps/web/src/components/friends/` |
| Direct and group messaging | Implemented locally with persistent history, attachments, presence, read state, reports, and browser tests | `apps/server/migrations/0010_messaging.sql`, `apps/server/src/messaging.ts`, `apps/server/tests/messaging.integration.test.mjs`, `apps/web/tests/e2e/messages.spec.ts` |
| Anonymous confessions | Implemented locally with rankings, anonymous comments, top item on feed, reports and audited identity review | `apps/server/migrations/0011_confessions.sql`, `apps/server/src/confessions.ts`, `apps/server/tests/confessions.integration.test.mjs`, `apps/web/tests/e2e/confessions.spec.ts` |
| College Corner | Student discussion board with seven new categories, legacy records, attachments, search, comments, votes and archived responses | `apps/server/migrations/0020_corner_discussions.sql`, `apps/server/src/collegeCorner.ts`, `apps/web/tests/e2e/cornerDiscussions.spec.ts` |
| Student discovery | Implemented locally with opt-in matching, explanations, group suggestions, privacy filters and browser tests | `apps/server/migrations/0013_discovery.sql`, `apps/server/src/discovery.ts`, `apps/server/tests/discovery.integration.test.mjs`, `apps/web/tests/e2e/discovery.spec.ts` |
| Campus Tech Hub | Implemented locally with projects, teams, resources, mentorship, events, announcements, membership and scoped admin tests | `apps/server/migrations/0014_tech_hub.sql`, `apps/server/src/techHub.ts`, `apps/server/tests/techHub.integration.test.mjs`, `apps/web/tests/e2e/techHub.spec.ts` |
| Notifications | Implemented locally with persistent inbox, live count, preferences, and desktop/mobile browser tests | `apps/server/migrations/0015_notifications.sql`, `apps/server/src/notifications.ts`, `apps/server/tests/notifications.integration.test.mjs`, `apps/web/tests/e2e/notifications.spec.ts` |
| Social frontend integration | Route chunks, feed cache and infinite loading, optimistic feed actions, loading skeleton, error boundary, and live sidebar counts implemented locally | `apps/web/src/App.tsx`, `apps/web/src/components/feed/FeedPage.tsx`, `docs/frontend.md` |
| Tournaments and result persistence | Not implemented | `/api/session/result` returns 501 |

Signup, email verification, profile editing, student search, communities, campus posts, comments, local PDF attachments, friend requests, friends-only profiles, and blocking are covered by desktop and mobile Playwright tests against local Docker Compose and Mailpit. Live production email delivery remains unverified.
