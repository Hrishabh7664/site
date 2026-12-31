ALTER TABLE conversations ADD COLUMN avatar_asset_id uuid UNIQUE REFERENCES media_assets(id) ON DELETE SET NULL;
ALTER TABLE conversations ADD CONSTRAINT group_avatar_only CHECK (avatar_asset_id IS NULL OR kind='group');
ALTER TABLE messages ADD COLUMN reply_to_id uuid REFERENCES messages(id) ON DELETE SET NULL;
CREATE INDEX messages_reply_to_idx ON messages(reply_to_id) WHERE reply_to_id IS NOT NULL;
