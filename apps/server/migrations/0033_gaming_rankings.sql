CREATE SEQUENCE gaming_result_order;
ALTER TABLE game_matches
  ADD COLUMN ranking_order bigint,
  ADD COLUMN result_player_count smallint CHECK (result_player_count BETWEEN 0 AND 40),
  ADD COLUMN result_has_winner boolean;

UPDATE game_matches m SET result_player_count=p.players, result_has_winner=p.has_winner
FROM (SELECT match_id, count(*)::smallint AS players, bool_or(winner) AS has_winner
  FROM game_match_participants GROUP BY match_id) p
WHERE m.id=p.match_id AND m.status='completed' AND m.result_digest IS NOT NULL;

CREATE INDEX game_matches_rankings_idx ON game_matches (game_id, ended_at)
  WHERE status = 'completed' AND result_digest IS NOT NULL;

CREATE TABLE gaming_rankings_revision (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  revision bigint NOT NULL DEFAULT 0
);
INSERT INTO gaming_rankings_revision DEFAULT VALUES;

CREATE VIEW gaming_ranked_results AS
SELECT m.id AS match_id, m.game_id, m.ended_at, p.user_id, p.score,
  CASE
    WHEN p.winner THEN 'win'
    WHEN p.rank = 1 AND NOT m.result_has_winner THEN 'draw'
    ELSE 'loss'
  END AS outcome
FROM game_matches m
JOIN game_match_participants p ON p.match_id = m.id
WHERE m.status = 'completed' AND m.result_digest IS NOT NULL AND m.result_player_count >= 2 AND p.rank IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM leaderboard_exclusions e WHERE e.match_id = m.id);

CREATE TABLE gaming_chess_ratings (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  rating integer NOT NULL
);

CREATE FUNCTION apply_gaming_chess_elo(target uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  players uuid[];
  outcomes text[];
  first_rating integer;
  second_rating integer;
  actual numeric;
  change integer;
BEGIN
  SELECT array_agg(user_id ORDER BY user_id), array_agg(outcome ORDER BY user_id)
    INTO players, outcomes FROM gaming_ranked_results WHERE match_id = target AND game_id = 'chess';
  IF coalesce(cardinality(players), 0) <> 2 THEN RETURN; END IF;
  INSERT INTO gaming_chess_ratings (user_id, rating)
    SELECT unnest(players), 1200 ON CONFLICT DO NOTHING;
  SELECT rating INTO first_rating FROM gaming_chess_ratings WHERE user_id = players[1];
  SELECT rating INTO second_rating FROM gaming_chess_ratings WHERE user_id = players[2];
  actual := CASE outcomes[1] WHEN 'win' THEN 1 WHEN 'draw' THEN 0.5 ELSE 0 END;
  change := round(32 * (actual - 1 / (1 + power(10::numeric, (second_rating - first_rating) / 400.0))));
  UPDATE gaming_chess_ratings SET rating = rating + CASE WHEN user_id = players[1] THEN change ELSE -change END
    WHERE user_id = ANY(players);
END;
$$;

CREATE FUNCTION rebuild_gaming_chess_elo() RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  match record;
BEGIN
  DELETE FROM gaming_chess_ratings;
  FOR match IN SELECT id FROM game_matches
    WHERE game_id = 'chess' AND status = 'completed' AND result_digest IS NOT NULL
    ORDER BY ranking_order NULLS FIRST, ended_at, id
  LOOP
    PERFORM apply_gaming_chess_elo(match.id);
  END LOOP;
END;
$$;

SELECT rebuild_gaming_chess_elo();
