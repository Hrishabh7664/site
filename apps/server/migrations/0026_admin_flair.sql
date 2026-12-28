ALTER TABLE users ADD CONSTRAINT guild_master_flair_exclusive
  CHECK (lower(coalesce(flair,'')) <> 'guild master' OR role = 'super_admin');
