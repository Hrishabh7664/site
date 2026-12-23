CREATE TABLE media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  storage_key text NOT NULL UNIQUE,
  filename text NOT NULL CHECK (char_length(filename) BETWEEN 1 AND 160),
  mime_type text NOT NULL CHECK (mime_type IN ('image/png','image/jpeg','image/webp','application/pdf')),
  byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 5242880),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE post_attachments (
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL UNIQUE REFERENCES media_assets(id) ON DELETE CASCADE,
  PRIMARY KEY(post_id,asset_id)
);
CREATE INDEX media_assets_owner_idx ON media_assets(owner_id,created_at DESC);
