# Guild administration and Tech Club access

Guild Master is the only platform administrator. Migration 0038 converts legacy platform and community moderation roles to ordinary roles. Community creators retain settings and invitation controls for their own existing communities. Conversation admins retain group-level controls and can organize group tournaments.

Signed-in college users can view, vote on, comment on and report Tech Club posts. A Tech Club member can also create posts and edit their own posts. Authorized Guild Master sessions can publish club events and announcements through `POST /api/admin/tech-club/publications`. Publication and membership changes are recorded in the admin audit log.

Guild Master controls club membership through `POST /api/admin/communities/:id/tech-membership`. Granting or revoking membership also adds or removes access to the dedicated club conversation in the same database transaction. Owners of chat attachments need current membership to retrieve their attachments. Public post attachments follow the visibility and block rules of the parent post. The API and WebSocket subscription enforce chat membership independently of the interface.

`GET /api/tech-hub/member-chat` returns the conversation identifier to current club members. The conversation appears in their ordinary Messages inbox. Club members cannot invite users through generic group controls. Membership revocation removes the conversation from their open browser and leaves their ability to view and discuss public club posts.
