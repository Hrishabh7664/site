# Guild Master deletion policy

Guild Master must select a reason and type `DELETE` for each permanent
deletion. The audit entry records the actor, target UUID, time, operation, and
reason category. It does not copy account details, content, or files.

- A post deletion removes the post, its discussion, and attached files across
  Guild. A comment deletion preserves nested replies as top-level comments.
  Deleting an attachment from a message preserves its caption or a removal marker.
- Account deletion removes the identity, profile, sessions, authentication
  challenges, social relationships, authored messages and comments, uploaded
  files, and the account's entries in match history. Guild Master cannot be
  deleted. A post with other people's replies keeps a placeholder so they
  remain accessible. Shared conversations and other people's messages remain.
  A direct conversation with a deleted participant is read-only for the
  remaining participant. If a group loses its sole administrator, its
  longest-standing remaining member takes over.
- Storage keys are queued for cleanup in the same database transaction.
  The cleanup worker retries failed object deletions. The database deletes
  the account's sessions before disconnecting its lobby and game connections.
- A deleted account can register again with a fresh identity and email code.
  If it was banned at deletion, Guild retains an HMAC of the email to block
  re-registration. Keep the authentication challenge secret stable for those
  bans, or plan how to preserve the original key before rotating it.

This policy applies to the active application database and configured media
storage. Backups follow their own retention schedule.
