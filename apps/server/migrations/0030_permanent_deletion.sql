-- Only an HMAC of the normalized address survives deletion of a banned account.
CREATE TABLE deleted_account_bans (
  email_digest char(64) PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE game_match_participants
  DROP CONSTRAINT game_match_participants_user_id_fkey,
  ADD CONSTRAINT game_match_participants_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE anonymous_identity_audit
  DROP CONSTRAINT anonymous_identity_audit_actor_id_fkey,
  ADD CONSTRAINT anonymous_identity_audit_actor_id_fkey
    FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE CASCADE;
