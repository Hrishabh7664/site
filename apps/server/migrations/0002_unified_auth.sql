DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='users' AND column_name='display_name') THEN
    ALTER TABLE users RENAME COLUMN display_name TO visible_name;
  END IF;
END $$;
ALTER TABLE users ALTER COLUMN visible_name DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS first_name text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_name text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS branch text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS admission_year integer;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url text;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='users' AND column_name='branch_code') THEN
    UPDATE users SET name=COALESCE(name, NULLIF(trim(initcap(coalesce(first_name,'')||' '||coalesce(last_name,''))),'')),
      branch=COALESCE(branch,branch_code), avatar_url=COALESCE(avatar_url,profile_picture_url);
    ALTER TABLE users ALTER COLUMN branch_code SET DEFAULT '';
    ALTER TABLE users ALTER COLUMN branch_name SET DEFAULT '';
    ALTER TABLE users ALTER COLUMN year_label SET DEFAULT '';
    ALTER TABLE users ALTER COLUMN profile_picture_url SET DEFAULT '';
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique_idx ON users(email);
CREATE TABLE IF NOT EXISTS user_sessions (
  id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id uuid NOT NULL, refresh_token_hash text NOT NULL,
  expires_at timestamptz NOT NULL, revoked_at timestamptz
);
