CREATE TABLE game_matches (
  id uuid PRIMARY KEY,
  game_id text NOT NULL CHECK (game_id IN ('slither','paperio','chess','tankwars')),
  room_code varchar(6) NOT NULL,
  server_id text NOT NULL,
  map text NOT NULL,
  mode text NOT NULL,
  status text NOT NULL DEFAULT 'started' CHECK (status IN ('started','completed','interrupted')),
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  result_digest char(64),
  CHECK ((status='started' AND ended_at IS NULL) OR (status<>'started' AND ended_at IS NOT NULL))
);
CREATE INDEX game_matches_status_started_idx ON game_matches(status,started_at);
CREATE INDEX game_matches_history_idx ON game_matches(started_at DESC,id DESC);

CREATE TABLE game_match_participants (
  match_id uuid NOT NULL REFERENCES game_matches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  score numeric(12,2) NOT NULL DEFAULT 0 CHECK (score>=0),
  rank smallint,
  winner boolean NOT NULL DEFAULT false,
  PRIMARY KEY(match_id,user_id),
  CHECK (rank IS NULL OR rank BETWEEN 1 AND 40)
);
CREATE INDEX game_match_participants_user_idx ON game_match_participants(user_id,match_id);
