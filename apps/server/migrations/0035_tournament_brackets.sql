CREATE TABLE tournament_bracket_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  team_id uuid REFERENCES tournament_teams(id) ON DELETE SET NULL,
  seed smallint NOT NULL CHECK (seed BETWEEN 1 AND 128),
  place smallint CHECK (place BETWEEN 1 AND 3),
  UNIQUE(tournament_id,id),
  UNIQUE(tournament_id,seed),
  UNIQUE(tournament_id,place)
);

CREATE TABLE tournament_bracket_players (
  tournament_id uuid NOT NULL,
  entry_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY(tournament_id,user_id),
  FOREIGN KEY(tournament_id,entry_id) REFERENCES tournament_bracket_entries(tournament_id,id) ON DELETE CASCADE
);
CREATE INDEX tournament_bracket_players_entry_idx ON tournament_bracket_players(tournament_id,entry_id);

CREATE TABLE tournament_fixtures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  round smallint NOT NULL CHECK (round BETWEEN 0 AND 7),
  slot smallint NOT NULL CHECK (slot BETWEEN 0 AND 63),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','ready','playing','decided')),
  entry_a uuid,
  entry_b uuid,
  winner_id uuid,
  loser_id uuid,
  decision text CHECK (decision IN ('match','seed_tiebreak','bye','no_show','double_no_show')),
  scheduled_at timestamptz,
  room_code varchar(6),
  game_match_id uuid UNIQUE REFERENCES game_matches(id) ON DELETE SET NULL,
  UNIQUE(tournament_id,round,slot),
  FOREIGN KEY(tournament_id,entry_a) REFERENCES tournament_bracket_entries(tournament_id,id),
  FOREIGN KEY(tournament_id,entry_b) REFERENCES tournament_bracket_entries(tournament_id,id),
  FOREIGN KEY(tournament_id,winner_id) REFERENCES tournament_bracket_entries(tournament_id,id),
  FOREIGN KEY(tournament_id,loser_id) REFERENCES tournament_bracket_entries(tournament_id,id),
  CHECK (entry_a IS NULL OR entry_b IS NULL OR entry_a<>entry_b),
  CHECK (winner_id IS NULL OR winner_id IS NOT DISTINCT FROM entry_a OR winner_id IS NOT DISTINCT FROM entry_b),
  CHECK (loser_id IS NULL OR loser_id IS NOT DISTINCT FROM entry_a OR loser_id IS NOT DISTINCT FROM entry_b),
  CHECK ((status='decided')=(decision IS NOT NULL))
);
CREATE INDEX tournament_fixtures_due_idx ON tournament_fixtures(scheduled_at) WHERE status IN ('ready','playing');

CREATE TABLE tournament_check_ins (
  fixture_id uuid NOT NULL REFERENCES tournament_fixtures(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  checked_in_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(fixture_id,user_id)
);
