CREATE TABLE posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid REFERENCES users(id) ON DELETE SET NULL,
  community_id uuid REFERENCES communities(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('text','question','poll')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 10000),
  anonymous boolean NOT NULL DEFAULT false,
  pinned_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT posts_anonymous_author CHECK (NOT anonymous OR author_id IS NULL)
);
CREATE INDEX posts_recent_idx ON posts(created_at DESC,id DESC) WHERE deleted_at IS NULL;
CREATE INDEX posts_community_recent_idx ON posts(community_id,created_at DESC,id DESC) WHERE deleted_at IS NULL;
CREATE INDEX posts_search_idx ON posts USING gin(to_tsvector('simple',body)) WHERE deleted_at IS NULL;

CREATE TABLE anonymous_post_authors (
  post_id uuid PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE poll_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 160),
  position smallint NOT NULL CHECK (position BETWEEN 0 AND 9),
  UNIQUE(post_id,id),
  UNIQUE(post_id,position)
);
CREATE TABLE poll_ballots (
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  option_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(post_id,user_id),
  FOREIGN KEY(post_id,option_id) REFERENCES poll_options(post_id,id) ON DELETE CASCADE
);

CREATE TABLE post_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  parent_id uuid,
  author_id uuid REFERENCES users(id) ON DELETE SET NULL,
  anonymous boolean NOT NULL DEFAULT false,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  UNIQUE(id,post_id),
  FOREIGN KEY(parent_id,post_id) REFERENCES post_comments(id,post_id),
  CONSTRAINT comments_anonymous_author CHECK (NOT anonymous OR author_id IS NULL)
);
CREATE INDEX post_comments_thread_idx ON post_comments(post_id,created_at,id);
CREATE TABLE anonymous_comment_authors (
  comment_id uuid PRIMARY KEY REFERENCES post_comments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE post_votes (
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  value smallint NOT NULL CHECK (value IN (-1,1)),
  PRIMARY KEY(post_id,user_id)
);
CREATE TABLE comment_votes (
  comment_id uuid NOT NULL REFERENCES post_comments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  value smallint NOT NULL CHECK (value IN (-1,1)),
  PRIMARY KEY(comment_id,user_id)
);
CREATE TABLE saved_posts (
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(post_id,user_id)
);
CREATE TABLE post_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(post_id,reporter_id)
);
CREATE TABLE anonymous_identity_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES users(id),
  post_id uuid REFERENCES posts(id),
  comment_id uuid REFERENCES post_comments(id),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 10 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((post_id IS NULL) <> (comment_id IS NULL))
);
