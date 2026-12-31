CREATE TABLE comment_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  comment_id uuid NOT NULL REFERENCES post_comments(id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(comment_id,reporter_id)
);
ALTER TABLE admin_report_decisions DROP CONSTRAINT admin_report_decisions_source_check;
ALTER TABLE admin_report_decisions ADD CONSTRAINT admin_report_decisions_source_check
  CHECK (source IN ('post','comment','message','user','community','game'));
