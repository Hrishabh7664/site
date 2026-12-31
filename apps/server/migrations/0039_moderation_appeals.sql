ALTER TABLE auth_challenges DROP CONSTRAINT auth_challenges_purpose_check;
ALTER TABLE auth_challenges ADD CONSTRAINT auth_challenges_purpose_check
  CHECK (purpose IN ('verify_email','recover_password','moderation_appeal'));

CREATE TABLE moderation_appeals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restriction text NOT NULL CHECK (restriction IN ('ban','suspension')),
  restriction_until timestamptz NOT NULL,
  statement text NOT NULL CHECK (char_length(statement) BETWEEN 20 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  decision text CHECK(decision IN ('upheld','lifted')),
  decided_at timestamptz,
  CHECK ((decision IS NULL) = (decided_at IS NULL)),
  UNIQUE(user_id,restriction,restriction_until)
);

CREATE INDEX moderation_appeals_queue ON moderation_appeals(created_at,id) WHERE decision IS NULL;
