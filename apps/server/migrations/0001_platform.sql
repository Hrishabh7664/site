ALTER TABLE IF EXISTS users RENAME TO legacy_arcade_users;
CREATE TABLE users (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  username text NOT NULL UNIQUE,
  display_name text NOT NULL,
  first_name text,
  last_name text,
  branch_code text NOT NULL,
  branch_name text NOT NULL,
  admission_year integer NOT NULL DEFAULT 0,
  year_number integer NOT NULL DEFAULT 0,
  year_label text NOT NULL,
  password_hash text,
  email_verified boolean NOT NULL DEFAULT false,
  otp_secret text,
  otp_expires_at timestamptz,
  role text NOT NULL DEFAULT 'student',
  bio text,
  profile_picture_url text NOT NULL,
  gaming_avatar_url text,
  use_gaming_avatar boolean NOT NULL DEFAULT false,
  academic_score numeric NOT NULL DEFAULT 0,
  community_score numeric NOT NULL DEFAULT 0,
  gaming_score numeric NOT NULL DEFAULT 0,
  privacy jsonb NOT NULL DEFAULT '{}',
  division text,
  flair text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
CREATE INDEX users_idx0 ON users (branch_code,year_number);
CREATE INDEX users_idx1 ON users (academic_score DESC);
CREATE INDEX users_idx2 ON users (community_score DESC);
CREATE INDEX users_idx3 ON users (gaming_score DESC);
CREATE TABLE user_sessions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id uuid NOT NULL,
  refresh_token_hash text NOT NULL,
  device text,
  ip inet,
  user_agent text,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
CREATE INDEX user_sessions_idx0 ON user_sessions (user_id);
CREATE INDEX user_sessions_idx1 ON user_sessions (expires_at);
CREATE INDEX user_sessions_idx2 ON user_sessions (family_id);
CREATE TABLE posts (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES users(id),
  is_anonymous boolean NOT NULL DEFAULT false,
  category text NOT NULL,
  scope text NOT NULL DEFAULT 'college',
  scope_ref text,
  title text,
  content text NOT NULL,
  media_urls text[] NOT NULL DEFAULT '{}',
  poll jsonb,
  upvotes integer NOT NULL DEFAULT 0,
  downvotes integer NOT NULL DEFAULT 0,
  score integer NOT NULL DEFAULT 0,
  comment_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
CREATE INDEX posts_idx0 ON posts (scope,scope_ref,created_at DESC);
CREATE INDEX posts_idx1 ON posts (score DESC,created_at DESC);
CREATE INDEX posts_idx2 ON posts (created_at DESC);
CREATE INDEX posts_idx3 ON posts (author_id,created_at DESC);
CREATE INDEX posts_idx4 ON posts (category,created_at DESC);
CREATE TABLE comments (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users(id),
  parent_id uuid REFERENCES comments(id) ON DELETE CASCADE,
  is_anonymous boolean NOT NULL DEFAULT false,
  content text NOT NULL,
  upvotes integer NOT NULL DEFAULT 0,
  downvotes integer NOT NULL DEFAULT 0,
  score integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
CREATE INDEX comments_idx0 ON comments (post_id,created_at);
CREATE INDEX comments_idx1 ON comments (parent_id);
CREATE INDEX comments_idx2 ON comments (post_id,score DESC);
CREATE TABLE votes (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_type text NOT NULL,
  target_id uuid NOT NULL,
  value smallint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
CREATE UNIQUE INDEX votes_idx0 ON votes (user_id,target_type,target_id);
CREATE INDEX votes_idx1 ON votes (target_type,target_id);
CREATE TABLE reports (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES users(id),
  target_type text NOT NULL,
  target_id uuid NOT NULL,
  reason text NOT NULL,
  details text,
  status text NOT NULL DEFAULT 'open',
  action text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
CREATE UNIQUE INDEX reports_idx0 ON reports (reporter_id,target_type,target_id);
CREATE INDEX reports_idx1 ON reports (status,created_at);
CREATE INDEX reports_idx2 ON reports (target_type,target_id,status);
CREATE TABLE confessions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES users(id),
  content text NOT NULL,
  category text NOT NULL DEFAULT 'general',
  upvotes integer NOT NULL DEFAULT 0,
  downvotes integer NOT NULL DEFAULT 0,
  score integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
CREATE INDEX confessions_idx0 ON confessions (score DESC);
CREATE INDEX confessions_idx1 ON confessions (created_at DESC);
CREATE INDEX confessions_idx2 ON confessions (category,score DESC);
CREATE TABLE college_corner_questions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES users(id),
  is_anonymous boolean NOT NULL DEFAULT false,
  title text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'open',
  hidden boolean NOT NULL DEFAULT false,
  upvotes integer NOT NULL DEFAULT 0,
  downvotes integer NOT NULL DEFAULT 0,
  score integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
CREATE INDEX college_corner_questions_idx0 ON college_corner_questions (score DESC);
CREATE INDEX college_corner_questions_idx1 ON college_corner_questions (status,created_at DESC);
CREATE INDEX college_corner_questions_idx2 ON college_corner_questions (created_at DESC);
CREATE TABLE college_corner_responses (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  question_id uuid NOT NULL REFERENCES college_corner_questions(id) ON DELETE CASCADE,
  responder_id uuid NOT NULL REFERENCES users(id),
  is_official boolean NOT NULL DEFAULT false,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
CREATE INDEX college_corner_responses_idx0 ON college_corner_responses (question_id,created_at);
CREATE TABLE friend_requests (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  from_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  PRIMARY KEY (id)
);
CREATE INDEX friend_requests_idx0 ON friend_requests (to_user_id,status);
CREATE INDEX friend_requests_idx1 ON friend_requests (from_user_id,status);
CREATE UNIQUE INDEX friend_requests_idx2 ON friend_requests (from_user_id,to_user_id) WHERE status='pending';
CREATE TABLE friendships (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id,friend_id)
);
CREATE INDEX friendships_idx0 ON friendships (friend_id);
CREATE TABLE conversations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  type text NOT NULL,
  name text,
  avatar_url text,
  created_by uuid NOT NULL REFERENCES users(id),
  dm_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
CREATE INDEX conversations_idx0 ON conversations (created_at DESC);
CREATE TABLE conversation_members (
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member',
  joined_at timestamptz NOT NULL DEFAULT now(),
  last_read_at timestamptz,
  PRIMARY KEY (conversation_id,user_id)
);
CREATE INDEX conversation_members_idx0 ON conversation_members (user_id);
CREATE TABLE messages (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES users(id),
  content text,
  media_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
CREATE INDEX messages_idx0 ON messages (conversation_id,created_at DESC,id DESC);
CREATE TABLE matches (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  game_id text NOT NULL,
  room_code text,
  host_id uuid NOT NULL REFERENCES users(id),
  status text NOT NULL DEFAULT 'finished',
  winner_id uuid REFERENCES users(id),
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
CREATE INDEX matches_idx0 ON matches (game_id,ended_at DESC);
CREATE TABLE match_players (
  match_id uuid NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id),
  score integer NOT NULL DEFAULT 0,
  rank integer,
  stats jsonb NOT NULL DEFAULT '{}',
  PRIMARY KEY (match_id,user_id)
);
CREATE INDEX match_players_idx0 ON match_players (user_id,match_id);
CREATE TABLE leaderboard_entries (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_id text NOT NULL,
  scope text NOT NULL,
  wins integer NOT NULL DEFAULT 0,
  losses integer NOT NULL DEFAULT 0,
  matches_played integer NOT NULL DEFAULT 0,
  highest_score integer NOT NULL DEFAULT 0,
  points integer NOT NULL DEFAULT 0,
  rank integer,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id,game_id,scope)
);
CREATE INDEX leaderboard_entries_idx0 ON leaderboard_entries (game_id,scope,points DESC,highest_score DESC);
CREATE TABLE academic_records (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  semester integer NOT NULL,
  gpa numeric(4,2) NOT NULL,
  verified boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id,semester)
);
CREATE INDEX academic_records_idx0 ON academic_records (gpa DESC);
CREATE TABLE badges (
  id text NOT NULL,
  name text NOT NULL,
  description text,
  icon text,
  color text,
  auto_rule jsonb,
  PRIMARY KEY (id)
);
CREATE TABLE user_badges (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  badge_id text NOT NULL REFERENCES badges(id) ON DELETE CASCADE,
  awarded_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  PRIMARY KEY (user_id,badge_id)
);
CREATE TABLE notifications (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}',
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
CREATE INDEX notifications_idx0 ON notifications (user_id,created_at DESC);
CREATE INDEX notifications_idx1 ON notifications (user_id,read_at);
CREATE TABLE interest_tags (
  id text NOT NULL,
  label text NOT NULL,
  category text,
  PRIMARY KEY (id)
);
CREATE TABLE user_interests (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tag_id text NOT NULL REFERENCES interest_tags(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id,tag_id)
);
CREATE TABLE tournaments (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  game_id text NOT NULL,
  name text NOT NULL,
  format text NOT NULL,
  team_size integer NOT NULL DEFAULT '1',
  status text NOT NULL DEFAULT 'registration',
  created_by uuid NOT NULL REFERENCES users(id),
  bracket jsonb,
  starts_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
CREATE TABLE tournament_participants (
  tournament_id uuid NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  team_id uuid,
  eliminated boolean NOT NULL DEFAULT false,
  final_rank integer,
  PRIMARY KEY (tournament_id,user_id)
);
CREATE TABLE community_events (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  points integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
CREATE INDEX community_events_idx0 ON community_events (created_at,user_id);
CREATE TABLE moderation_audit (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES users(id),
  target_id uuid NOT NULL,
  action text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);
CREATE INDEX username_prefix ON users (username text_pattern_ops);
CREATE INDEX display_prefix ON users (lower(display_name) text_pattern_ops);
ALTER TABLE votes ADD CHECK (value IN (-1,1));
ALTER TABLE users ADD CHECK (role IN ('student','moderator','admin','official'));
INSERT INTO badges(id,name) VALUES ('first_blood','First Blood'),('gaming_champion','Gaming Champion'),('campus_elite','Campus Elite');
INSERT INTO interest_tags(id,label) VALUES ('coding','Coding'),('valorant','Valorant'),('cricket','Cricket'),('music','Music');
DO $$ BEGIN IF to_regclass('legacy_arcade_users') IS NOT NULL THEN
 INSERT INTO users(id,email,username,display_name,profile_picture_url,flair,created_at,branch_code,branch_name,admission_year,year_number,year_label)
 SELECT id,id::text||'@legacy.invalid',username,display_name,avatar_url,flair,created_at,'UNKNOWN','Unknown',0,0,'Legacy' FROM legacy_arcade_users;
END IF; END $$;
