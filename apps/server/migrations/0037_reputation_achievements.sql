ALTER TABLE post_votes ADD COLUMN credited_at timestamptz;
ALTER TABLE post_votes ALTER COLUMN credited_at SET DEFAULT now();
ALTER TABLE comment_votes ADD COLUMN credited_at timestamptz;
ALTER TABLE comment_votes ALTER COLUMN credited_at SET DEFAULT now();

CREATE TABLE accepted_answers (
  post_id uuid PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  comment_id uuid NOT NULL,
  accepted_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (comment_id,post_id) REFERENCES post_comments(id,post_id) ON DELETE CASCADE
);

CREATE TABLE achievement_catalog (
  code text PRIMARY KEY,
  label text NOT NULL UNIQUE,
  priority smallint NOT NULL,
  manual boolean NOT NULL DEFAULT true,
  reputation_points smallint NOT NULL DEFAULT 0 CHECK (reputation_points>=0)
);
INSERT INTO achievement_catalog(code,label,priority,manual,reputation_points) VALUES
  ('guild_master','Guild Master',1000,false,0),
  ('campus_head','Campus Head',950,false,0),
  ('campus_elite','Campus Elite',900,false,0),
  ('tournament_winner','Tournament Winner',875,true,0),
  ('academic_excellence','Academic Excellence',850,true,5),
  ('gaming_champion','Gaming Champion',825,true,0),
  ('tournament_top_three','Tournament Top Three',800,true,0),
  ('tech_club_member','Tech Club Member',750,false,0),
  ('community_contributor','Community Contributor',700,true,0),
  ('helpful_student','Helpful Student',650,true,0),
  ('event_participation','Event Participation',600,true,2);

CREATE TABLE achievement_grants (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code text NOT NULL REFERENCES achievement_catalog(code),
  awarded_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  granted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY(user_id,code),
  CHECK (expires_at IS NULL OR expires_at>awarded_at)
);

CREATE TABLE technical_reputation_approvals (
  post_id uuid PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  approved_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  approved_at timestamptz NOT NULL DEFAULT now()
);

CREATE VIEW community_reputation_posts AS
SELECT p.id,p.author_id,p.created_at
FROM posts p LEFT JOIN communities c ON c.id=p.community_id
JOIN users u ON u.id=p.author_id
WHERE p.deleted_at IS NULL AND NOT p.anonymous AND u.email_verified_at IS NOT NULL
  AND (p.community_id IS NULL OR (c.visibility='public' AND c.archived_at IS NULL));

CREATE VIEW community_reputation_votes AS
WITH candidates AS (
  SELECT p.author_id AS user_id,v.user_id AS voter_id,p.id AS target,v.credited_at
  FROM post_votes v JOIN community_reputation_posts p ON p.id=v.post_id
  WHERE v.value=1 AND v.credited_at IS NOT NULL AND p.author_id<>v.user_id
  UNION ALL
  SELECT c.author_id,v.user_id,c.id,v.credited_at
  FROM comment_votes v JOIN post_comments c ON c.id=v.comment_id
  JOIN community_reputation_posts p ON p.id=c.post_id
  WHERE v.value=1 AND v.credited_at IS NOT NULL AND c.deleted_at IS NULL AND NOT c.anonymous
    AND c.author_id<>v.user_id
), eligible AS (
  SELECT x.* FROM candidates x JOIN users u ON u.id=x.voter_id
  WHERE u.email_verified_at <= x.credited_at AND u.banned_at IS NULL
    AND (u.suspended_until IS NULL OR u.suspended_until<=now())
    AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=x.user_id AND b.blocked_id=x.voter_id)
      OR (b.blocked_id=x.user_id AND b.blocker_id=x.voter_id))
), capped AS (
  SELECT x.*,row_number() OVER(PARTITION BY x.user_id,x.voter_id,date_trunc('week',x.credited_at AT TIME ZONE 'UTC')
    ORDER BY x.credited_at,x.target) AS n
  FROM eligible x WHERE NOT EXISTS(SELECT 1 FROM eligible y WHERE y.user_id=x.voter_id AND y.voter_id=x.user_id
    AND (y.credited_at AT TIME ZONE 'UTC')::date=(x.credited_at AT TIME ZONE 'UTC')::date)
)
SELECT user_id,voter_id,target FROM capped WHERE n<=3;

CREATE VIEW community_reputation AS
WITH helpful AS (
  SELECT c.author_id AS user_id,a.accepted_by,a.accepted_at,
    row_number() OVER(PARTITION BY c.author_id,a.accepted_by,date_trunc('week',a.accepted_at AT TIME ZONE 'UTC')
      ORDER BY a.accepted_at,a.post_id) AS n
  FROM accepted_answers a JOIN post_comments c ON c.id=a.comment_id
  JOIN community_reputation_posts p ON p.id=a.post_id AND p.author_id=a.accepted_by
  JOIN users author ON author.id=a.accepted_by
  WHERE c.deleted_at IS NULL AND NOT c.anonymous AND c.author_id<>a.accepted_by
    AND author.banned_at IS NULL AND (author.suspended_until IS NULL OR author.suspended_until<=now())
    AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=c.author_id AND b.blocked_id=a.accepted_by)
      OR (b.blocked_id=c.author_id AND b.blocker_id=a.accepted_by))
), qualifying_discussions AS (
  SELECT p.author_id AS user_id,p.id,p.created_at
  FROM community_reputation_posts p
  WHERE (SELECT count(DISTINCT v.voter_id) FROM community_reputation_votes v WHERE v.target=p.id)>=3
    AND (SELECT count(DISTINCT c.author_id) FROM post_comments c JOIN users u ON u.id=c.author_id
      WHERE c.post_id=p.id AND c.author_id<>p.author_id AND c.deleted_at IS NULL AND NOT c.anonymous
        AND char_length(c.body)>=20 AND u.email_verified_at IS NOT NULL AND u.banned_at IS NULL
        AND (u.suspended_until IS NULL OR u.suspended_until<=now())
        AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=c.author_id AND b.blocked_id=p.author_id)
          OR (b.blocked_id=c.author_id AND b.blocker_id=p.author_id)))>=2
), discussion_points AS (
  SELECT user_id,row_number() OVER(PARTITION BY user_id,(created_at AT TIME ZONE 'UTC')::date ORDER BY created_at,id) AS n
  FROM qualifying_discussions
), events AS (
  SELECT user_id,'upvote' AS kind,1 AS points FROM community_reputation_votes
  UNION ALL SELECT user_id,'helpful',5 FROM helpful WHERE n=1
  UNION ALL SELECT user_id,'discussion',3 FROM discussion_points WHERE n<=2
  UNION ALL SELECT p.author_id,'technical',8 FROM technical_reputation_approvals t
    JOIN community_reputation_posts p ON p.id=t.post_id
  UNION ALL SELECT g.user_id,'achievement',a.reputation_points FROM achievement_grants g
    JOIN achievement_catalog a ON a.code=g.code
    WHERE g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at>now()) AND a.reputation_points>0
)
SELECT user_id,sum(points)::int AS points,count(*) FILTER(WHERE kind='upvote')::int AS upvotes,
  count(*) FILTER(WHERE kind='helpful')::int AS helpful_answers,
  count(*) FILTER(WHERE kind='discussion')::int AS discussions,
  count(*) FILTER(WHERE kind='technical')::int AS technical_contributions,
  coalesce(sum(points) FILTER(WHERE kind='achievement'),0)::int AS achievement_points
FROM events GROUP BY user_id;

CREATE VIEW active_achievements AS
WITH merits AS (
  SELECT id AS user_id,'guild_master' AS code FROM users WHERE role='super_admin'
  UNION SELECT id,'campus_head' FROM users WHERE flair='Campus Head'
  UNION SELECT user_id,'campus_elite' FROM academic_campus_elite
  UNION SELECT m.user_id,'tech_club_member' FROM community_memberships m JOIN communities c ON c.id=m.community_id
    WHERE c.slug='tech-hub' AND c.archived_at IS NULL
  UNION SELECT p.user_id,'tournament_winner' FROM tournament_bracket_players p JOIN tournament_bracket_entries e ON e.id=p.entry_id WHERE e.place=1
  UNION SELECT p.user_id,'tournament_top_three' FROM tournament_bracket_players p JOIN tournament_bracket_entries e ON e.id=p.entry_id WHERE e.place IN(1,2,3)
  UNION SELECT user_id,'community_contributor' FROM community_reputation WHERE points>=50
  UNION SELECT user_id,'helpful_student' FROM community_reputation WHERE helpful_answers>=3
  UNION SELECT user_id,code FROM achievement_grants WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at>now())
)
SELECT DISTINCT m.user_id,m.code,c.label,c.priority FROM merits m JOIN achievement_catalog c ON c.code=m.code
LEFT JOIN achievement_grants g ON g.user_id=m.user_id AND g.code=m.code
WHERE NOT c.manual OR g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at>now());

CREATE FUNCTION guild_primary_flair(student uuid, existing text) RETURNS text STABLE LANGUAGE sql AS $$
  SELECT CASE WHEN existing IN ('Guild Master','Campus Head') THEN existing ELSE
    coalesce((SELECT label FROM active_achievements WHERE user_id=student ORDER BY priority DESC LIMIT 1),
      CASE WHEN NOT EXISTS(SELECT 1 FROM achievement_catalog WHERE lower(label)=lower(existing)) THEN existing END) END;
$$;
