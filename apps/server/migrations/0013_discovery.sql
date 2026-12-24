CREATE TABLE discovery_preferences (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  opt_in boolean NOT NULL DEFAULT false,
  hobbies text[] NOT NULL DEFAULT '{}',
  games text[] NOT NULL DEFAULT '{}',
  technical_interests text[] NOT NULL DEFAULT '{}',
  career_goals text[] NOT NULL DEFAULT '{}',
  personality_preferences text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (cardinality(hobbies)<=20),
  CHECK (cardinality(games)<=20),
  CHECK (cardinality(technical_interests)<=20),
  CHECK (cardinality(career_goals)<=20),
  CHECK (cardinality(personality_preferences)<=20)
);
CREATE INDEX discovery_opt_in_idx ON discovery_preferences(user_id) WHERE opt_in;
