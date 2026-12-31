# Guild tournaments

The Arcade provides tournament discovery, registration and enrollment history. A Guild Master session can schedule college-wide or branch events from the existing administration portal. Verified students can create invite-only competitions. A conversation administrator can also organize a tournament for members of that group. Group authority cannot be used to manage a different group.

## Registration and enrollment

- A tournament has a start time, a registration deadline at or before the start, and an entry limit from 2 to 128. Team tournaments count teams toward the limit.
- A team holds two to four players. The captain reserves an entry and invites eligible players, who accept individually. Each student may have one entry per tournament. Chess supports individual entry.
- Branch and group eligibility use the student's current branch or conversation membership. Private entries require an invitation or the organizer's account. An active block prevents new invitations between the captain and invitee.
- Tournament registration and capacity checks hold a lock on the tournament row. Retrying an accepted registration returns success without taking another slot.
- Guild Master changes use the existing administrator session and audit trail. Private organizers and current group administrators can cancel a competition from the Arcade. Cancelling a running competition freezes its bracket and preserves completed game records.

## API

| Endpoint | Purpose |
| --- | --- |
| `GET /api/tournaments` and `GET /api/tournaments/:id` | List eligible tournaments and view registration details |
| `POST /api/tournaments` | Create a private or group competition |
| `POST /api/tournaments/:id/join` | Register as an individual or accept an invited `teamId` |
| `POST /api/tournaments/:id/teams` | Register a team and send the proposed roster invitations |
| `PATCH /api/tournaments/:id` | Cancel an eligible group or private competition |
| `GET/POST /api/admin/tournaments`, `PATCH /api/admin/tournaments/:id` | Review, schedule and update tournaments as Guild Master |

The Arcade links invitations through the existing notification service. Recipients see only tournaments for which they are eligible.

Migration `0034_tournament_registration` adds registration scopes, deadlines, invitations and rosters to existing tournaments. It preserves existing entries, and removing a creator account retains the tournament record.

## Brackets and match decisions

Migration `0035_tournament_brackets` adds seeded entries, fixtures, check-ins and final placements. The scheduler generates single-elimination brackets after registration closes. Organizers can also generate a bracket after the deadline. Incomplete teams are omitted. Chess seeds use Elo. Other games use the mean of the registered players' gaming points for that game. Earlier registration breaks equal seeds. Standard balanced seed positions supply byes.

Participants can check in and open their assigned room within 15 minutes of the scheduled start. The private room admits only fixture participants and requires the complete roster before launch. The existing authoritative game server runs the match. The backend records and validates the game result, then advances the winner and updates standings in the same transaction. Identical retries advance once. The losing semifinal entries meet in the third-place playoff when the bracket has at least three entries.

For individual matches, the trusted winner flag decides advancement. Team tournaments add the authoritative scores of the players on each side. An exact tie advances the better seed. If only one complete side checks in, that side advances after the grace period. When neither side checks in, both are eliminated. When both sides check in but fail to launch, they receive a new window. An abandoned or interrupted match is reopened for another attempt. A competition can end without a placement when the relevant sides did not appear.

The detail endpoint returns fixtures and placements. Scoped Socket.IO signals prompt current viewers to refresh. Scheduled match alerts use the existing notification service, and ready rooms send authorized join links. Guild Master bracket generation and scheduling require an audit reason.
