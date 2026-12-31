# Guild Arcade rankings

The Arcade rankings use completed multiplayer matches accepted by the existing internal results API. PostgreSQL supplies match totals, wins, losses, draws, win percentage, highest score and total score. Solo sessions, interrupted and abandoned matches, matches without a trusted result digest, and matches excluded by Guild Master do not contribute.

## Ranking rules

- A win earns three points and a draw earns one point. If the server reports no winner, participants tied at rank one receive a draw. Other participants receive a loss.
- Overall and non-Chess lists rank by points, win percentage, then wins. Raw scores are displayed in their original game units. The overall list does not use raw score to rank players across games.
- All-time Chess ranks by Elo. Each player starts at 1,200. A result changes the first player's rating by `round(32 × (actual − expected))`, where `expected = 1 / (1 + 10^((opponent rating − player rating) / 400))`. The opponent receives the opposite change. A win, draw and loss are scored as 1, 0.5 and 0. Both Blitz and Rapid use a shared Chess rating. A match must retain both participants to affect Elo.
- Daily, weekly and monthly lists use calendar periods in UTC. Weeks start on Monday. Chess lists for those periods rank by points earned in the period and display each player's current all-time Elo.

## API and access

`GET /api/leaderboards/gaming` requires a valid Guild session. Filters are `game=overall|slither|paperio|chess|tankwars`, `scope=college|branch|friends`, and `period=daily|weekly|monthly|all`. Defaults are overall, college and all time. Branch scope defaults to the viewer's branch and accepts an explicit `branch`. Friends scope includes the viewer and accepted friends. Pagination uses `limit` from 1 to 50 and `offset`. The response contains `items` and `nextOffset`.

Rows contain a verified player's visible identity, flair, rank and match statistics. The server filters profiles by current visibility, accepted friendships and blocks in either direction. It excludes banned or suspended accounts and the Guild Master. Emails, real names and authentication data are absent from the response.

## Database and caching

Migration `0033_gaming_rankings` retains match history, adds a view over trusted results, and initializes persisted Elo from historical Chess results in match completion order. Historical multiplayer eligibility is based on retained participant records. New results preserve the final roster count and winner flag so removing a participant does not reclassify the remaining players' results. Live matches update Elo and the ranking revision in the same transaction as result completion. An identical retry completes idempotently, and a conflicting retry is rejected. The revision row serializes match, exclusion and account-erasure changes. An authorized exclusion or erased Chess participant rebuilds Elo from the remaining eligible matches in recorded order. Exclusions retain the original result and require the existing Guild Master authorization and audit action.

Redis caches only the numeric aggregates from PostgreSQL for 60 seconds per result revision and period. PostgreSQL applies visibility and relationships on every request. Large aggregate sets and Redis failures use the database directly.

Competitive achievements depend on the tournament and achievements milestones.
