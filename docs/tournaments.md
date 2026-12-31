# Guild tournaments

The Arcade provides tournament discovery, registration and enrollment history. A Guild Master session can schedule college-wide or branch events from the existing administration portal. Verified students can create invite-only competitions. A conversation administrator can also organize a tournament for members of that group. Group authority cannot be used to manage a different group.

## Registration and enrollment

- A tournament has a start time, a registration deadline at or before the start, and an entry limit from 2 to 128. Team tournaments count teams toward the limit.
- A team holds two to four players. The captain reserves an entry and invites eligible players, who accept individually. Each student may have one entry per tournament. Chess supports individual entry.
- Branch and group eligibility use the student's current branch or conversation membership. Private entries require an invitation or the organizer's account. An active block prevents new invitations between the captain and invitee.
- Tournament registration and capacity checks hold a lock on the tournament row. Retrying an accepted registration returns success without taking another slot.
- Guild Master changes use the existing administrator session and audit trail. Private organizers and current group administrators can cancel a scheduled or open competition from the Arcade.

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

Migration `0034_tournament_registration` adds registration scopes, deadlines, invitations and rosters to existing tournaments. It preserves existing entries, and removing a creator account retains the tournament record. The next tournament milestone connects bracket matches and advancement to trusted game-server results.
