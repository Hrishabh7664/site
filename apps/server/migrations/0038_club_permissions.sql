ALTER TABLE communities DROP CONSTRAINT tech_hub_requires_private_visibility;
UPDATE communities SET visibility='public' WHERE slug='tech-hub';
ALTER TABLE communities ADD CONSTRAINT tech_hub_requires_public_visibility
  CHECK (slug <> 'tech-hub' OR visibility='public');

UPDATE users SET role='student' WHERE role NOT IN ('student','super_admin');
ALTER TABLE users ADD CONSTRAINT guild_platform_roles CHECK (role IN ('student','super_admin'));
UPDATE community_memberships SET role='member' WHERE role<>'member';
ALTER TABLE community_memberships ADD CONSTRAINT guild_community_members_only CHECK (role='member');

CREATE TABLE community_chats (
  community_id uuid PRIMARY KEY REFERENCES communities(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL UNIQUE REFERENCES conversations(id) ON DELETE CASCADE
);

WITH room AS (
  INSERT INTO conversations(kind,name) VALUES('group','Tech Club members') RETURNING id
)
INSERT INTO community_chats(community_id,conversation_id)
SELECT c.id,room.id FROM communities c CROSS JOIN room WHERE c.slug='tech-hub';

INSERT INTO conversation_members(conversation_id,user_id)
SELECT cc.conversation_id,m.user_id FROM community_chats cc
JOIN community_memberships m ON m.community_id=cc.community_id;

CREATE FUNCTION sync_community_chat_membership() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    INSERT INTO conversation_members(conversation_id,user_id)
      SELECT conversation_id,NEW.user_id FROM community_chats WHERE community_id=NEW.community_id
      ON CONFLICT DO NOTHING;
    RETURN NEW;
  END IF;
  DELETE FROM conversation_members cm USING community_chats cc
    WHERE cc.community_id=OLD.community_id AND cm.conversation_id=cc.conversation_id AND cm.user_id=OLD.user_id;
  RETURN OLD;
END;
$$;

CREATE TRIGGER sync_community_chat_membership AFTER INSERT OR DELETE ON community_memberships
  FOR EACH ROW EXECUTE FUNCTION sync_community_chat_membership();
