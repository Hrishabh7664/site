UPDATE communities SET visibility='private' WHERE type IN ('branch','year','division');
ALTER TABLE communities ADD CONSTRAINT academic_communities_private CHECK (type NOT IN ('branch','year','division') OR visibility='private');
