ALTER TABLE game_matches ADD COLUMN clock_seconds smallint
  CHECK (clock_seconds IS NULL OR (game_id = 'chess' AND clock_seconds IN (180, 600)));
