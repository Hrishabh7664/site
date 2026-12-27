# Communities

Migrations `0021_academic_community_privacy.sql` and `0022_academic_memberships.sql` make branch and admission-cohort communities private and add academic-year (`academic-year-N`) and division (`division-BRANCH-N-DIVISION`) communities. Academic year rolls over on July 1 UTC from admission year; division is student-entered and is not college-verified. Verified students are enrolled automatically. Changing division removes the previous automatic division membership and adds the new one. Existing community posts remain intact.

Community, post and media routes refresh academic membership before access checks. Nonmembers cannot read private community posts or attachments. Manual joining, invites, leaving and changing an academic community to public are blocked. College-wide and independent interest communities retain their access rules.

`0006_communities.sql` creates communities and memberships with unique slugs and unique `(community_id,user_id)` membership. Campus, branch, and admission-year communities are seeded idempotently and all previously verified or approved accounts are backfilled. On new email confirmation, `communityService.autoJoinDefaults` adds those three memberships in the verification transaction. Academic memberships are marked `auto_joined` and cannot be left.

Types: `college_wide`, `branch`, `year`, `division`, `interest`, `technical`, and `custom`. Students may create interest, technical, and custom communities. Academic communities are created by the membership service. Division is editable profile data and was explicitly chosen as eligible for these communities; it is not a verified claim.

All `/api/communities` routes require an active session. Lists show public communities plus private communities of which the viewer is a member. Private detail, member list, and join requests return 403 to non-members. Private interest and technical membership is invite-only through an administrator endpoint. Community admins and moderators may update description and visibility for non-academic communities; admins may grant or revoke moderator membership roles. A creator becomes a community admin. Other members can join public communities and leave non-academic communities.

`GET /api/communities?type=&q=` returns `items` with `memberCount`, `viewerRole`, and `autoJoined`. `GET /api/communities/:slug` adds the first ten visible members. `GET /api/communities/:slug/members?cursor=&limit=` returns an opaque, stable membership cursor. Member names in previews and lists respect profile privacy: friends-only and private profiles are omitted for other viewers.

Community pages use these real endpoints. The shared post system handles community discussion.
