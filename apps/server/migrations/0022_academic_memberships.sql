-- Academic year rolls over on July 1. Division is self-reported by students.
UPDATE users SET academic_year=CASE
  WHEN (EXTRACT(YEAR FROM current_date)::int - CASE WHEN EXTRACT(MONTH FROM current_date)<7 THEN 1 ELSE 0 END - admission_year + 1) BETWEEN 1 AND 8
  THEN EXTRACT(YEAR FROM current_date)::int - CASE WHEN EXTRACT(MONTH FROM current_date)<7 THEN 1 ELSE 0 END - admission_year + 1
  ELSE NULL END
WHERE email_verified_at IS NOT NULL OR access_approved_at IS NOT NULL;

INSERT INTO communities(slug,name,type,visibility)
SELECT DISTINCT 'academic-year-'||academic_year,'Year '||academic_year,'year','private'
FROM users WHERE academic_year IS NOT NULL AND (email_verified_at IS NOT NULL OR access_approved_at IS NOT NULL)
ON CONFLICT(slug) DO NOTHING;

INSERT INTO communities(slug,name,type,visibility)
SELECT DISTINCT 'division-'||branch||'-'||academic_year||'-'||lower(regexp_replace(trim(division),'[^a-zA-Z0-9]+','-','g')),
  upper(branch)||' Year '||academic_year||' Division '||trim(division),'division','private'
FROM users WHERE academic_year IS NOT NULL AND division IS NOT NULL AND trim(division)<>''
  AND (email_verified_at IS NOT NULL OR access_approved_at IS NOT NULL)
ON CONFLICT(slug) DO NOTHING;

INSERT INTO community_memberships(community_id,user_id,auto_joined)
SELECT c.id,u.id,true FROM users u JOIN communities c ON c.slug='academic-year-'||u.academic_year
  OR (u.division IS NOT NULL AND trim(u.division)<>'' AND c.slug='division-'||u.branch||'-'||u.academic_year||'-'||lower(regexp_replace(trim(u.division),'[^a-zA-Z0-9]+','-','g')))
WHERE u.academic_year IS NOT NULL AND (u.email_verified_at IS NOT NULL OR u.access_approved_at IS NOT NULL)
ON CONFLICT(community_id,user_id) DO NOTHING;
