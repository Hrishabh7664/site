# Community reputation and achievements

The Community rankings tab shows the top 50 eligible college profiles, with a branch filter. PostgreSQL calculates points from persisted votes, accepted answers, approved technical contributions and achievements. Current profile visibility, blocks, suspensions and bans determine which accounts a viewer can see.

| Contribution | Points | Limits |
| --- | ---: | --- |
| Eligible upvote | 1 | Three per voter and recipient per UTC week across posts and comments |
| Accepted answer | 5 | One per question and one per approving author and recipient per UTC week |
| Quality discussion | 3 | Three distinct eligible upvoters and two distinct verified commenters with replies of at least 20 characters. Two discussions per author per UTC day |
| Approved Tech Club project or resource | 8 | One Guild Master approval per contribution |
| Academic Excellence grant | 5 | One active grant per student |
| Event Participation grant | 2 | One active grant per student |

Accounts need verified email to contribute to reputation. Votes exchanged by the same pair on the same UTC day earn no reputation. Duplicate requests update the existing vote. Self-voting is rejected for both named and anonymous content. Reputation excludes anonymous, removed and private-community content. Existing votes remain in post totals. Votes recorded before the credit timestamp was added cannot earn reputation. Removing a vote, deleting a contribution or revoking a grant removes its points. These safeguards limit reciprocal and repeated voting. A coordinated group of distinct verified accounts can still warrant administrative review.

Question owners can accept one named answer from another student. The accepted answer is marked in its original discussion. The server verifies ownership, conversation access and blocks.

## Achievements

The centralized catalog supports Campus Elite, Academic Excellence, Community Contributor, Gaming Champion, Tournament Winner, Tournament Top Three, Helpful Student, Tech Club Member, Event Participation, Campus Head and Guild Master. Official standings determine Campus Elite and automatic tournament achievements. Community Contributor is earned at 50 reputation points and Helpful Student at three credited answers. Current Tech Club membership determines its member flair. The original Campus Head and Guild Master identity flairs retain priority and their existing colors.

Guild Master can award and revoke eligible catalog achievements with an audit reason and optional expiration. Revocation and expiration also suppress the same derived award when the achievement allows manual management. Eligibility governs the system-managed identity, academic and club flairs. Profiles list all active achievements. Posts, comments, chats, Arcade player identities and leaderboard rows display the highest-priority eligible flair. Anonymous content keeps its existing author protections.

## API and database

- `GET /api/leaderboards/community?branch=` lists eligible reputation rankings.
- `PUT /api/posts/:id/accepted-answer` accepts a named reply using `commentId` or clears the answer with `null`.
- Guild Master uses `GET /api/admin/achievements`, `GET /api/admin/users/:id/achievements` and `PUT /api/admin/users/:id/achievements/:code` for catalog review and award changes.
- `PUT /api/admin/posts/:id/technical-credit` approves or revokes technical contribution points.
- Migration `0037_reputation_achievements` keeps the existing vote records and adds timestamps, approved contributions, grants and read views.
