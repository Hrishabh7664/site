# Campus feed and discussion threads

Posts, questions, polls, comments and nested replies use one set of records for the campus feed and community forums. `community_id IS NULL` means campus-wide. Public community posts can be read by authenticated students; writing, voting, and commenting require membership. Private community content requires membership even to read. The author of a post can edit or soft-delete it. Community moderators and administrators can pin and remove posts. Reports are stored for later moderation review.

Anonymous posts and comments have null public `author_id` and use restricted mapping tables. Ordinary post and comment responses never include those mappings. An explicit moderator identity route records an audit reason before returning a post author's ID; it requires a community moderator/administrator or global administrator. Anonymous comment identity review and a full moderation queue are still pending.

`GET /api/posts` accepts `community`, `sort=recent|trending`, `q`, `saved=true`, `cursor`, and `limit` (maximum 30). Recent and trending lists use opaque cursor tuples; community pins sort first. `GET /api/posts/:id/comments` uses a separate cursor. Poll ballots have a `(post_id,user_id)` primary key and votes have `(post_id,user_id)` and `(comment_id,user_id)` primary keys. Changing a vote replaces the existing row. The web feed caches short-lived query results, loads further pages on scroll, and rolls back optimistic vote and save changes after API failures.

The feed is backed by real APIs. The messaging, confessions, College Corner, Tech Club, and leaderboard pages still contain provisional sample content and are later Phase 2 modules.
