EXPLAIN SELECT id FROM posts WHERE scope='branch' AND scope_ref='it' ORDER BY created_at DESC LIMIT 20;
EXPLAIN SELECT id FROM posts ORDER BY score DESC,created_at DESC LIMIT 20;
EXPLAIN SELECT value FROM votes WHERE user_id='00000000-0000-4000-8000-000000000001' AND target_type='post' AND target_id='00000000-0000-4000-8000-000000000001';
EXPLAIN SELECT user_id FROM leaderboard_entries WHERE game_id='slither' AND scope='all' ORDER BY points DESC,highest_score DESC LIMIT 20;
EXPLAIN SELECT id FROM messages WHERE conversation_id='00000000-0000-4000-8000-000000000001' ORDER BY created_at DESC LIMIT 20;
EXPLAIN SELECT id FROM friend_requests WHERE to_user_id='00000000-0000-4000-8000-000000000001' AND status='pending';
