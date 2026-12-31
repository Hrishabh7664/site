ALTER TABLE media_cleanup_jobs
  ADD COLUMN next_attempt_at timestamptz NOT NULL DEFAULT now();
--> statement-breakpoint
CREATE INDEX media_cleanup_jobs_due_idx ON media_cleanup_jobs (next_attempt_at, storage_key);
--> statement-breakpoint
CREATE INDEX user_sessions_expiry_idx ON user_sessions (expires_at);
