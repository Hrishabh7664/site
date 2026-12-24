# Confessions

`0011_confessions.sql` adds a category for posts created through `POST /api/confessions`. The server always stores them as anonymous posts, with the author in the restricted `anonymous_post_authors` table. Public confession responses contain the body, category, aggregate counts, and the viewer's own vote and ownership flag; they never contain an author ID, name, or email. The generic campus feed excludes confessions.

`GET /api/confessions` supports `rank=daily|weekly|all|trending`, `category`, `limit`, and an opaque `cursor`. Daily starts at the database day's midnight; weekly and trending cover the last seven days. Trending uses votes and comment count weighted by age. `GET /api/confessions/top` returns the highest ranked visible confession created today, or `null`. `GET /api/confessions/:id` returns one permitted confession.

Confessions reuse post voting, comments, edit/delete, reports, and moderation routes. Comments on a confession are forced anonymous by the server even when the caller sends `anonymous:false`; reply nesting and voting use the existing comment API. Only the author may edit or delete their confession, unless an authorized moderator deletes it. Anonymous author review uses `POST /api/posts/:id/moderation/identity`, which requires a moderator role, a reason, and writes an audit record before returning the restricted mapping. Ordinary API and Socket.IO responses do not include that mapping. Blocking hides a blocked author's confession and comments.

The authenticated feed displays Top Confession of the Day when one exists. The separate confession page contains the composer, category filter, rankings, voting, and discussion.
