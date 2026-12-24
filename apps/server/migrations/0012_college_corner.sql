CREATE TABLE corner_items (
  post_id uuid PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('question','complaint','suggestion')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','under_review','response_received','resolved')),
  status_updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX corner_items_status_idx ON corner_items(status,post_id);
CREATE TABLE corner_official_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES corner_items(post_id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users(id),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX corner_official_responses_post_idx ON corner_official_responses(post_id,created_at);
