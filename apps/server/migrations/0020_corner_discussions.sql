ALTER TABLE corner_items DROP CONSTRAINT corner_items_type_check;
ALTER TABLE corner_items ADD CONSTRAINT corner_items_type_check CHECK (type IN ('notice','lost_found','question','campus_problem','suggestion','event','general_discussion','complaint'));
