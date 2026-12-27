ALTER TABLE users ADD COLUMN suspended_until timestamptz;
ALTER TABLE users ADD COLUMN banned_at timestamptz;
ALTER TABLE users ADD CONSTRAINT guild_master_identity CHECK (role <> 'super_admin' OR lower(email) = 'guild3935@gmail.com');
CREATE UNIQUE INDEX guild_master_singleton ON users ((role)) WHERE role = 'super_admin';

CREATE FUNCTION protect_guild_master() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.role = 'super_admin' THEN RAISE EXCEPTION 'Guild Master cannot be deleted'; END IF;
  IF TG_OP = 'UPDATE' AND OLD.role = 'super_admin' AND
    (NEW.role IS DISTINCT FROM OLD.role OR NEW.email IS DISTINCT FROM OLD.email OR NEW.banned_at IS NOT NULL OR NEW.suspended_until IS NOT NULL)
    THEN RAISE EXCEPTION 'Guild Master identity cannot be restricted or demoted'; END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER protect_guild_master BEFORE UPDATE OR DELETE ON users FOR EACH ROW EXECUTE FUNCTION protect_guild_master();

CREATE TABLE admin_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  purpose text NOT NULL CHECK (purpose IN ('bootstrap','login')),
  code_hash text NOT NULL,
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_challenges_recent ON admin_challenges(user_id,purpose,created_at DESC);

CREATE TABLE admin_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 1000),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_audit_recent ON admin_audit(created_at DESC,id DESC);

CREATE TABLE admin_report_decisions (
  source text NOT NULL CHECK (source IN ('post','message','user','community','game')),
  report_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('dismissed','resolved')),
  decided_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 1000),
  decided_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(source,report_id)
);
CREATE TABLE community_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  community_id uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(community_id,reporter_id)
);
CREATE TABLE game_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES game_matches(id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reported_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(match_id,reporter_id,reported_id)
);
CREATE TABLE admin_warnings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE platform_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO platform_settings(key,value) VALUES
 ('registration_open','true'),('maintenance_mode','false'),('anonymous_posts_enabled','true'),
 ('messaging_enabled','true'),('uploads_enabled','true'),('competitive_enabled','false'),
 ('max_post_length','4000'),('max_upload_bytes','10485760'),
 ('terms','""'),('community_guidelines','""'),('moderation_policy','""'),('announcement','""');

CREATE TABLE game_controls (
  game_id text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT true,
  competitive_enabled boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO game_controls(game_id,enabled) VALUES ('slither',true),('paperio',true),('chess',true),('tankwars',true),('minimilitia',false);

ALTER TABLE communities ADD COLUMN archived_at timestamptz;
ALTER TABLE communities ADD COLUMN rules text NOT NULL DEFAULT '';

CREATE TABLE tournaments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 120),
  game_id text NOT NULL REFERENCES game_controls(game_id),
  starts_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','open','running','completed','cancelled')),
  rules jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE tournament_entries (
  tournament_id uuid NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tournament_id,user_id)
);
