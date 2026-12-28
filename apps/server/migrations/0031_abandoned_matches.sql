ALTER TABLE game_matches DROP CONSTRAINT game_matches_status_check;
ALTER TABLE game_matches ADD CONSTRAINT game_matches_status_check
  CHECK (status IN ('started','completed','interrupted','abandoned'));
