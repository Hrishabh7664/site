ALTER TABLE users ADD COLUMN academic_year smallint;
ALTER TABLE users ADD CONSTRAINT users_academic_year_check CHECK (academic_year IS NULL OR academic_year BETWEEN 1 AND 8);
