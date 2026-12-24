CREATE TABLE confessions (
  post_id uuid PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('campus','relationships','academics','gratitude','other'))
);
CREATE INDEX confessions_category_idx ON confessions(category,post_id);
