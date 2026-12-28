ALTER TABLE admin_challenges DROP CONSTRAINT admin_challenges_purpose_check;
ALTER TABLE admin_challenges ADD CONSTRAINT admin_challenges_purpose_check
  CHECK (purpose IN ('bootstrap','login','reset_password'));
