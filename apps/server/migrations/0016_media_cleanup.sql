CREATE TABLE media_cleanup_jobs (
  storage_key text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0
);
