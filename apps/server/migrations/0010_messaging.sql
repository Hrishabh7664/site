CREATE TABLE conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('direct','group')),
  name text CHECK (name IS NULL OR char_length(name) BETWEEN 2 AND 80),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind='direct' AND name IS NULL) OR (kind='group' AND name IS NOT NULL))
);
CREATE TABLE direct_conversations (
  conversation_id uuid PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
  user_low uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_high uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE(user_low,user_high),
  CHECK (user_low < user_high)
);
CREATE TABLE conversation_members (
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('member','admin')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  last_read_at timestamptz NOT NULL DEFAULT now(),
  muted_until timestamptz,
  PRIMARY KEY(conversation_id,user_id)
);
CREATE INDEX conversation_members_user_idx ON conversation_members(user_id,conversation_id);

CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id uuid REFERENCES users(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('text','image','attachment','game_invite')),
  body text CHECK (body IS NULL OR char_length(body) BETWEEN 1 AND 4000),
  asset_id uuid UNIQUE REFERENCES media_assets(id) ON DELETE SET NULL,
  game_id text,
  room_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CHECK ((kind='text' AND body IS NOT NULL AND asset_id IS NULL AND room_code IS NULL)
    OR (kind IN ('image','attachment') AND asset_id IS NOT NULL AND room_code IS NULL)
    OR (kind='game_invite' AND game_id IS NOT NULL AND room_code IS NOT NULL AND asset_id IS NULL))
);
CREATE INDEX messages_history_idx ON messages(conversation_id,created_at DESC,id DESC) WHERE deleted_at IS NULL;
CREATE TABLE message_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(message_id,reporter_id)
);
