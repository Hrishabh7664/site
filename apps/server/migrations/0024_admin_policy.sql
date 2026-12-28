INSERT INTO platform_settings(key,value) VALUES
 ('posts_enabled','true'),
 ('community_creation_enabled','true'),
 ('auth_rate_multiplier','1')
ON CONFLICT(key) DO NOTHING;
UPDATE platform_settings SET value='5242880'::jsonb WHERE key='max_upload_bytes' AND value='10485760'::jsonb;
