CREATE TABLE academic_eligibility_overrides (
  community_id uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  decision text NOT NULL CHECK (decision IN ('allow','deny')),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 10 AND 1000),
  updated_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(community_id,user_id)
);
CREATE INDEX academic_eligibility_user ON academic_eligibility_overrides(user_id);

CREATE TABLE leaderboard_exclusions (
  match_id uuid PRIMARY KEY REFERENCES game_matches(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 10 AND 1000),
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
