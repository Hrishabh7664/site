# Communities

`0006_communities.sql` creates communities and memberships with unique slugs and unique `(community_id,user_id)` membership. Campus, branch, and admission-year communities are seeded idempotently and all previously verified or approved accounts are backfilled. On new email confirmation, `communityService.autoJoinDefaults` adds those three memberships in the verification transaction. Academic memberships are marked `auto_joined` and cannot be left.

Types: `college_wide`, `branch`, `year`, `division`, `interest`, `technical`, and `custom`. Students may create interest, technical, and custom communities. College representatives and global admins may create academic types. Division is editable profile data, so no division community is auto-assigned without approved identity information.

All `/api/communities` routes require an active session. Lists show public communities plus private communities of which the viewer is a member. Private detail, member list, and join requests return 403 to non-members. Private membership is invite-only through an administrator endpoint. Community admins and moderators may update description and visibility; admins may grant or revoke moderator membership roles. A creator becomes a community admin. Other members can join public communities and leave non-academic communities.

`GET /api/communities?type=&q=` returns `items` with `memberCount`, `viewerRole`, and `autoJoined`. `GET /api/communities/:slug` adds the first ten visible members. `GET /api/communities/:slug/members?cursor=&limit=` returns an opaque, stable membership cursor. Member names in previews and lists respect profile privacy: friends-only and private profiles are omitted for other viewers.

Community pages use these real endpoints. Posts, feed, and messaging are outside Phase 1; the community detail page states that posts are coming later.
