ALTER TABLE users ADD CONSTRAINT campus_head_email_identity CHECK (
  lower(coalesce(email,'')) !~ '^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)?@tsdcem\.ac\.in$'
  OR (
    role='student' AND flair='Campus Head'
    AND branch IS NULL AND admission_year IS NULL AND academic_year IS NULL
    AND division IS NULL AND latest_sgpa IS NULL AND latest_sgpa_semester IS NULL
  )
);

ALTER TABLE users ADD CONSTRAINT campus_head_flair_exclusive CHECK (
  lower(coalesce(flair,'')) <> 'campus head'
  OR lower(coalesce(email,'')) ~ '^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)?@tsdcem\.ac\.in$'
);
