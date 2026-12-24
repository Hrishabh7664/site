CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  type text NOT NULL CHECK (type IN ('friend_request','friend_accepted','reply','mention','message','community_announcement','game_invite','moderation')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 160),
  link text NOT NULL CHECK (char_length(link) BETWEEN 1 AND 200),
  dedup_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);
CREATE INDEX notifications_user_recent_idx ON notifications(user_id,created_at DESC,id DESC);
CREATE INDEX notifications_user_unread_idx ON notifications(user_id,created_at DESC) WHERE read_at IS NULL;
CREATE TABLE notification_preferences (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('friend_request','friend_accepted','reply','mention','message','community_announcement','game_invite','moderation')),
  enabled boolean NOT NULL DEFAULT true,
  PRIMARY KEY(user_id,type)
);
