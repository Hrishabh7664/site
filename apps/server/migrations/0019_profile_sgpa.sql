ALTER TABLE users ADD COLUMN latest_sgpa numeric(4,2);
ALTER TABLE users ADD COLUMN latest_sgpa_semester smallint;
ALTER TABLE users ADD CONSTRAINT users_latest_sgpa_range CHECK (latest_sgpa IS NULL OR latest_sgpa BETWEEN 0 AND 10);
ALTER TABLE users ADD CONSTRAINT users_latest_sgpa_semester_range CHECK (latest_sgpa_semester IS NULL OR latest_sgpa_semester BETWEEN 1 AND 16);
ALTER TABLE users ADD CONSTRAINT users_latest_sgpa_pair CHECK ((latest_sgpa IS NULL) = (latest_sgpa_semester IS NULL));
