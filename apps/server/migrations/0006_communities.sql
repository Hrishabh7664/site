CREATE TABLE communities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  type text NOT NULL CHECK (type IN ('college_wide','branch','year','division','interest','technical','custom')),
  visibility text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','private')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE community_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  community_id uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('member','moderator','admin')),
  auto_joined boolean NOT NULL DEFAULT false,
  joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (community_id,user_id)
);
CREATE INDEX community_memberships_user_idx ON community_memberships(user_id,community_id);
CREATE INDEX community_memberships_list_idx ON community_memberships(community_id,joined_at,id);
CREATE INDEX communities_type_idx ON communities(type,name);

INSERT INTO communities(slug,name,description,type) VALUES ('campus','Campus','The college-wide student community.','college_wide') ON CONFLICT(slug) DO NOTHING;
INSERT INTO communities(slug,name,type)
SELECT 'branch-'||code, upper(code)||' Branch', 'branch'
FROM unnest(ARRAY['it','ce','extc','mech','civil','electrical','aids','ecs']) AS code
ON CONFLICT(slug) DO NOTHING;
INSERT INTO communities(slug,name,type)
SELECT 'year-'||year_value, 'Admission '||year_value, 'year'
FROM (SELECT generate_series(2020,2027) AS year_value UNION SELECT DISTINCT admission_year FROM users WHERE admission_year IS NOT NULL) AS years
ON CONFLICT(slug) DO NOTHING;

INSERT INTO community_memberships(community_id,user_id,auto_joined)
SELECT c.id,u.id,true FROM users u JOIN communities c ON c.slug IN ('campus','branch-'||u.branch,'year-'||u.admission_year)
WHERE (u.email_verified_at IS NOT NULL OR u.access_approved_at IS NOT NULL)
ON CONFLICT(community_id,user_id) DO NOTHING;
