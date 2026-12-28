UPDATE communities SET visibility = 'private' WHERE slug = 'tech-hub';

ALTER TABLE communities ADD CONSTRAINT tech_hub_requires_private_visibility
  CHECK (slug <> 'tech-hub' OR visibility = 'private');
