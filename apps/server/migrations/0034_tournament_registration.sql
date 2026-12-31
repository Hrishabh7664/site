ALTER TABLE tournaments
  ADD COLUMN scope text NOT NULL DEFAULT 'college' CHECK (scope IN ('college','branch','group','private')),
  ADD COLUMN branch text CHECK (branch IS NULL OR char_length(branch) BETWEEN 1 AND 40),
  ADD COLUMN conversation_id uuid REFERENCES conversations(id) ON DELETE SET NULL,
  ADD COLUMN registration_deadline timestamptz,
  ADD COLUMN team_size smallint NOT NULL DEFAULT 1 CHECK (team_size BETWEEN 1 AND 4),
  ALTER COLUMN created_by DROP NOT NULL,
  DROP CONSTRAINT tournaments_created_by_fkey,
  ADD CONSTRAINT tournaments_created_by_fkey FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  ADD CHECK ((scope='branch') = (branch IS NOT NULL)),
  ADD CHECK (scope='group' OR conversation_id IS NULL),
  ADD CHECK (registration_deadline IS NULL OR registration_deadline <= starts_at),
  ADD CHECK (game_id<>'chess' OR team_size=1);
CREATE INDEX tournaments_conversation_idx ON tournaments(conversation_id) WHERE conversation_id IS NOT NULL;

CREATE TABLE tournament_invitations (
  tournament_id uuid NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (tournament_id,user_id)
);

CREATE TABLE tournament_teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  captain_id uuid REFERENCES users(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 40),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tournament_id,id)
);
CREATE UNIQUE INDEX tournament_team_name_idx ON tournament_teams(tournament_id,lower(name));

ALTER TABLE tournament_entries ADD COLUMN team_id uuid,
  ADD CONSTRAINT tournament_entries_team_fkey FOREIGN KEY (tournament_id,team_id)
    REFERENCES tournament_teams(tournament_id,id) ON DELETE CASCADE;
CREATE INDEX tournament_entries_team_idx ON tournament_entries(team_id) WHERE team_id IS NOT NULL;

CREATE TABLE tournament_team_invitations (
  team_id uuid NOT NULL REFERENCES tournament_teams(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (team_id,user_id)
);
