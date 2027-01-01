# Guild API

All account, profile, and community routes are under `/api`. Authenticated routes accept the access token in `Authorization: Bearer <token>`. The browser client also uses the rotating refresh cookie. See [auth.md](auth.md), [profiles.md](profiles.md), and [communities.md](communities.md) for access and privacy rules.

| Area | Routes |
| --- | --- |
| Authentication | `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/verification/confirm`, `/auth/verification/resend`, `/auth/recovery/request`, `/auth/recovery/complete`; `PATCH /auth/me` |
| Profiles | `GET /profile/me`, `PATCH /profile/me`, `GET /profile/:userId`, `GET /profile/search?q=`, `GET /profile/me/export` |
| Communities | `GET /communities`, `POST /communities`, `GET /communities/:slug`, `POST /communities/:slug/join`, `POST /communities/:slug/leave`, `GET /communities/:slug/members`, `PATCH /communities/:slug`, `PATCH /communities/:slug/members/:userId`, `POST /communities/:slug/invite` |
| Posts and comments | `GET/POST /posts`, `GET/PATCH/DELETE /posts/:id`, `PUT /posts/:id/vote`, `/posts/:id/save`, `/posts/:id/poll`, `/posts/:id/pin`, `POST /posts/:id/report`, `GET/POST /posts/:id/comments`, `PATCH/DELETE /comments/:id`, `PUT /comments/:id/vote` |
| Media | `POST /media`, `GET/DELETE /media/:id` |
| Friends and blocks | `GET /friends`, `/friends/requests`, `/friends/status/:userId`, `/friends/mutual/:userId`, `POST /friends/requests`, `/friends/requests/:id/accept|reject|cancel`, `DELETE /friends/:userId`, `GET/POST /blocks`, `DELETE /blocks/:userId`, `POST /users/:userId/report` |
| Messaging | `GET /conversations`, `GET /conversations?inbox=requests`, `POST /conversations/direct`, `POST /conversations/:id/request-decision`, `POST /conversations/groups`, `GET /conversations/:id`, `GET/POST /conversations/:id/messages`, `POST /conversations/:id/read`, `GET /conversations/:id/presence`, `PATCH /conversations/:id/mute`, `POST /conversations/:id/members`, `DELETE/PATCH /conversations/:id/members/:userId`, `POST /messages/:id/report` |
| Confessions | `GET/POST /confessions`, `GET /confessions/top`, `GET /confessions/:id`; post vote, comment, report, edit, delete and audited moderation routes also apply |
| College Corner | `GET/POST /college-corner`, `GET/DELETE /college-corner/:id`, `PATCH /college-corner/:id/status`, `POST /college-corner/:id/responses`; post vote, comment and report routes also apply |
| Discovery | `GET/PUT /discovery/me`, `GET /discovery/recommendations`, `GET /discovery/groups` |
| Tech Club | `GET/POST /tech-hub`, `GET/PATCH/DELETE /tech-hub/:id`, `GET /tech-hub/member-chat`, `POST /admin/tech-club/publications`, `POST /admin/communities/:id/tech-membership`. See [Tech Club permissions](tech-club-permissions.md). |
| Moderation appeals | `POST /auth/appeals/request` sends a mailbox challenge for eligible restrictions. `POST /auth/appeals` consumes the code and files one appeal per restriction. Guild Master reviews with `GET /admin/appeals` and `POST /admin/appeals/:id/decision`. |
| Community deletion | Guild Master can call `DELETE /admin/communities/:id` with a deletion reason and `confirm: "DELETE"`. Custom, interest, and optional technical communities can be removed with their discussions, memberships, and attachments. Campus-wide, academic communities, and Tech Club are protected. |
| Campus highlights | `GET /campus/highlights` returns the Guild Master announcement and up to three communities by eligible posts during the past week. The feed also uses the existing confession, trending post, ranking and discovery endpoints, `GET /tournaments?upcoming=true` and `GET /tech-hub?sort=upcoming`. |
| Notifications | `GET /notifications`, `/notifications/unread-count`, `/notifications/preferences`; `POST /notifications/:id/read`, `/notifications/read-all`; `PUT /notifications/preferences` |

Validation failures and authorization failures return an `error` object with `code` and `message`. Integration tests in `apps/server/tests` exercise request bodies, authorization, and response shapes. The Socket.IO arcade handshake uses the same access token as the website.

The API supplies an `X-Request-ID` response header for correlation. Include that ID when reporting a failed request. Production mutation requests with an unrelated browser origin return HTTP 403 and `FORBIDDEN_ORIGIN`. The gateway blocks `/api/internal/` routes. The public `GET /api/health/live` endpoint checks that the process responds, and `GET /api/health` returns HTTP 503 when a PostgreSQL or Redis probe fails.

## Student data export

`GET /api/profile/me/export` authenticates the caller and selects that account. The optional `section` query parameter accepts `profile`, `posts`, `comments` or `messages` and defaults to `profile`. The response is marked `private, no-store`.

Responses contain `version: 1`, the selected `section` and `nextCursor`. The profile section includes `profile` and `academics`. Other sections return up to 100 `items`. If a response supplies a cursor, pass it as `after` for the same section. Messages include the student's own sent text and metadata. Attachment bytes, other participants' messages and moderation records are excluded.

See [messaging.md](messaging.md) for message kinds, membership rules, and Socket.IO events.
See [confessions.md](confessions.md) for anonymous response and ranking rules.
See [college-corner.md](college-corner.md) for representative permissions and official responses.
See [discovery.md](discovery.md) for opt-in matching and privacy rules.
See [tech-hub.md](tech-hub.md) for technical formats and scoped club administration.
See [notifications.md](notifications.md) for notification types, preferences, and socket events.

## Arcade rankings

`GET /api/leaderboards/gaming` returns the authenticated student's eligible view of trusted Arcade results. See the [filters, pagination and privacy contract](gaming-rankings.md#api-and-access).

## Tournaments

See the [tournament registration, invitation and authorization contract](tournaments.md).

## Academic rankings

See the [academic review, consent and publication contract](academic-rankings.md#api).

## Community reputation

See the [rankings, accepted answers and achievement authorization contract](reputation-achievements.md#api-and-database).
## Message requests

A direct chat with a discoverable non-friend starts as a pending request. The sender can send one text message of up to 1,000 characters. The recipient sees it in their requests inbox and can accept, decline, block or report it. Presence, typing, read receipts, attachments, game invitations and subsequent messages become available on acceptance. Starting a new request is limited to ten recipients per account in 24 hours. Prior conversations and group access continue to use their existing rules.

## Campus highlights

The feed displays the current Guild Master announcement from platform settings and community activity over seven days. Its other sections query the scoped tournament schedule, public Tech Club events, trusted Arcade standings, consented academic rankings and the existing opt-in student discovery service. An entry appears only when its source API has eligible data for the viewer.

## Discussion threads and messages

`GET /posts/:id/comments` accepts `parent=root` for the first level or a comment ID for its direct replies. The `sort` options are `best`, `top`, `latest` and `controversial`. The optional `q` value searches visible comment bodies. Branches and search results are paginated. `POST /comments/:id/report` submits an eligible comment to the Guild Master reports queue.

Conversation summaries include the latest visible message and its timestamp, the permitted student avatar, and the optional private group picture. `POST /conversations/groups` accepts an existing staged image as `avatarAssetId`. Text and attachment messages can quote a visible message in the same conversation through `replyToId`. The server checks membership, private media access and blocks when returning quotes or group pictures.
