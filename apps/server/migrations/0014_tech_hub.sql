INSERT INTO communities(slug,name,description,type,visibility)
VALUES('tech-hub','Campus Tech Hub','Student projects, technical discussions, learning and events.','technical','public')
ON CONFLICT(slug) DO NOTHING;
INSERT INTO community_memberships(community_id,user_id,role)
SELECT c.id,u.id,'admin' FROM communities c CROSS JOIN users u
WHERE c.slug='tech-hub' AND u.role='tech_club_admin'
ON CONFLICT(community_id,user_id) DO UPDATE SET role='admin';

CREATE TABLE tech_hub_items (
  post_id uuid PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('software','cloud_devops','cybersecurity','ai','robotics','game_development','open_source','hackathons')),
  format text NOT NULL CHECK (format IN ('discussion','project','team','resource','mentorship','event','announcement')),
  github_url text,
  event_at timestamptz,
  team_size smallint,
  CHECK (github_url IS NULL OR char_length(github_url)<=300),
  CHECK ((format='event')=(event_at IS NOT NULL)),
  CHECK ((format='team')=(team_size IS NOT NULL)),
  CHECK (team_size IS NULL OR team_size BETWEEN 2 AND 25)
);
CREATE INDEX tech_hub_items_category_idx ON tech_hub_items(category,format,post_id);
