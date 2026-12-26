-- Legacy accounts may already share a visible name. Preserve them, but reject
-- every new or changed assignment that matches another account, ignoring case.
CREATE FUNCTION enforce_users_visible_name_unique() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.visible_name IS NOT DISTINCT FROM OLD.visible_name THEN
      RETURN NEW;
    END IF;
  END IF;
  IF NEW.visible_name IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext(lower(NEW.visible_name)));
    IF EXISTS (
      SELECT 1 FROM users
      WHERE id <> NEW.id AND lower(visible_name) = lower(NEW.visible_name)
    ) THEN
      RAISE EXCEPTION 'visible name already in use'
        USING ERRCODE = '23505', CONSTRAINT = 'users_visible_name_unique';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_visible_name_unique
BEFORE INSERT OR UPDATE OF visible_name ON users
FOR EACH ROW EXECUTE FUNCTION enforce_users_visible_name_unique();
