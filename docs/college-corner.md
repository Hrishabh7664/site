# College Corner

Migration `0012_college_corner.sql` adds a subtype for student concerns and a separate official response table. Items reuse posts, comments, votes, reports, anonymous author mappings, and the identity review audit. They are excluded from the ordinary campus feed. A student can submit a question, complaint, or suggestion, optionally anonymously. Anonymous identity fields are absent from ordinary responses; real names and emails are never returned. Visible names follow profile privacy.

`GET /api/college-corner` supports `type`, `status`, `sort=recent|supported`, `limit`, and an opaque `cursor`. `POST /api/college-corner` accepts `{body,type,anonymous}`. `GET /api/college-corner/:id` returns a permitted item, its status, aggregate support, and official responses. The existing post vote, comment, report, and audited identity routes apply. `DELETE /api/college-corner/:id` allows the author or a moderator role to remove an item.

Statuses are `open`, `under_review`, `response_received`, and `resolved`. Only the `college_rep`, `admin`, and `super_admin` roles can call `PATCH /api/college-corner/:id/status` or `POST /api/college-corner/:id/responses`. The server reads the role from PostgreSQL for each request. An official response has a separate `designation: "official"` field and is visually marked in the UI. Adding one moves an unresolved item to `response_received`; a resolved item remains resolved. Ordinary student comments cannot impersonate an official response.

The local integration and browser tests use a disposable account temporarily assigned `college_rep`, then restore its student role. No production representative account is provisioned by this module.
