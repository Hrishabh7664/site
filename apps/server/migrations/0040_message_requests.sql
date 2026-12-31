CREATE TABLE message_requests (
  conversation_id uuid PRIMARY KEY REFERENCES direct_conversations(conversation_id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  first_message_at timestamptz,
  decided_at timestamptz,
  CHECK ((status='pending')=(decided_at IS NULL)),
  CHECK (status='pending' OR first_message_at IS NOT NULL)
);

CREATE INDEX message_requests_sender_recent ON message_requests(sender_id,created_at DESC);
