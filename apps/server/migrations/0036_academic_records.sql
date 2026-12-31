CREATE TABLE academic_records (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  semester smallint NOT NULL CHECK (semester BETWEEN 1 AND 16),
  sgpa numeric(4,2) NOT NULL CHECK (sgpa BETWEEN 0 AND 10),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','rejected')),
  ranking_consent boolean NOT NULL DEFAULT false,
  evidence_reference text CHECK (evidence_reference IS NULL OR char_length(evidence_reference) BETWEEN 3 AND 160),
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id,semester),
  CHECK (status<>'verified' OR (evidence_reference IS NOT NULL AND reviewed_at IS NOT NULL))
);
CREATE INDEX academic_records_rank_idx ON academic_records(semester,sgpa DESC,user_id)
  WHERE status='verified' AND ranking_consent;
CREATE INDEX academic_records_review_idx ON academic_records(status,updated_at DESC);

INSERT INTO academic_records(user_id,semester,sgpa)
  SELECT id,latest_sgpa_semester,latest_sgpa FROM users
  WHERE latest_sgpa IS NOT NULL AND branch IS NOT NULL AND admission_year IS NOT NULL;

CREATE FUNCTION sync_profile_academic_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.latest_sgpa,NEW.latest_sgpa_semester) IS NOT DISTINCT FROM (OLD.latest_sgpa,OLD.latest_sgpa_semester)
    THEN RETURN NEW; END IF;
  IF NEW.latest_sgpa IS NULL THEN
    UPDATE academic_records SET ranking_consent=false,updated_at=now()
      WHERE user_id=NEW.id AND semester=OLD.latest_sgpa_semester;
  ELSIF NEW.branch IS NOT NULL AND NEW.admission_year IS NOT NULL THEN
    INSERT INTO academic_records(user_id,semester,sgpa) VALUES(NEW.id,NEW.latest_sgpa_semester,NEW.latest_sgpa)
    ON CONFLICT(user_id,semester) DO UPDATE SET sgpa=excluded.sgpa,status='pending',ranking_consent=false,
      evidence_reference=NULL,reviewed_by=NULL,reviewed_at=NULL,updated_at=now()
    WHERE academic_records.sgpa IS DISTINCT FROM excluded.sgpa;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER sync_profile_academic_record AFTER UPDATE OF latest_sgpa,latest_sgpa_semester ON users
  FOR EACH ROW EXECUTE FUNCTION sync_profile_academic_record();

CREATE VIEW academic_official_records AS
SELECT a.user_id,a.semester,a.sgpa,u.visible_name,u.flair,u.branch,u.academic_year
FROM academic_records a JOIN users u ON u.id=a.user_id
WHERE a.status='verified' AND a.ranking_consent AND u.email_verified_at IS NOT NULL
  AND u.role<>'super_admin' AND u.branch IS NOT NULL AND u.admission_year IS NOT NULL
  AND u.visible_name IS NOT NULL AND u.privacy_profile='college'
  AND u.banned_at IS NULL AND (u.suspended_until IS NULL OR u.suspended_until<=now());

CREATE VIEW academic_campus_elite AS
SELECT user_id FROM (
  SELECT DISTINCT ON(user_id) user_id,sgpa,semester FROM academic_official_records ORDER BY user_id,semester DESC
) latest ORDER BY sgpa DESC,semester DESC,user_id LIMIT 50;
