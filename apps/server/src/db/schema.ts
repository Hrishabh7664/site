import {
  pgTable,
  uuid,
  integer,
  smallint,
  numeric,
  text,
  boolean,
  jsonb,
  timestamp,
  inet,
  primaryKey,
  index,
  uniqueIndex,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const users = pgTable(
  "users",
  {
    id: uuid()
      .notNull()
      .default(sql`gen_random_uuid()`),
    email: text().notNull().unique(),
    username: text().notNull().unique(),
    display_name: text().notNull(),
    first_name: text(),
    last_name: text(),
    branch_code: text().notNull(),
    branch_name: text().notNull(),
    admission_year: integer()
      .notNull()
      .default(sql`0`),
    year_number: integer()
      .notNull()
      .default(sql`0`),
    year_label: text().notNull(),
    password_hash: text(),
    email_verified: boolean()
      .notNull()
      .default(sql`false`),
    otp_secret: text(),
    otp_expires_at: timestamp({ withTimezone: true }),
    role: text()
      .notNull()
      .default(sql`'student'`),
    bio: text(),
    profile_picture_url: text().notNull(),
    gaming_avatar_url: text(),
    use_gaming_avatar: boolean()
      .notNull()
      .default(sql`false`),
    academic_score: numeric()
      .notNull()
      .default(sql`0`),
    community_score: numeric()
      .notNull()
      .default(sql`0`),
    gaming_score: numeric()
      .notNull()
      .default(sql`0`),
    privacy: jsonb()
      .notNull()
      .default(sql`'{}'`),
    division: text(),
    flair: text(),
    created_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
    updated_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.id] }),
    index("users_idx0").on(t.branch_code, t.year_number),
    index("users_idx1").on(t.academic_score.desc()),
    index("users_idx2").on(t.community_score.desc()),
    index("users_idx3").on(t.gaming_score.desc()),
  ],
);

export const user_sessions = pgTable(
  "user_sessions",
  {
    id: uuid()
      .notNull()
      .default(sql`gen_random_uuid()`),
    user_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    family_id: uuid().notNull(),
    refresh_token_hash: text().notNull(),
    device: text(),
    ip: inet(),
    user_agent: text(),
    expires_at: timestamp({ withTimezone: true }).notNull(),
    revoked_at: timestamp({ withTimezone: true }),
    created_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.id] }),
    index("user_sessions_idx0").on(t.user_id),
    index("user_sessions_idx1").on(t.expires_at),
    index("user_sessions_idx2").on(t.family_id),
  ],
);

export const posts = pgTable(
  "posts",
  {
    id: uuid()
      .notNull()
      .default(sql`gen_random_uuid()`),
    author_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id),
    is_anonymous: boolean()
      .notNull()
      .default(sql`false`),
    category: text().notNull(),
    scope: text()
      .notNull()
      .default(sql`'college'`),
    scope_ref: text(),
    title: text(),
    content: text().notNull(),
    media_urls: text()
      .array()
      .notNull()
      .default(sql`'{}'`),
    poll: jsonb(),
    upvotes: integer()
      .notNull()
      .default(sql`0`),
    downvotes: integer()
      .notNull()
      .default(sql`0`),
    score: integer()
      .notNull()
      .default(sql`0`),
    comment_count: integer()
      .notNull()
      .default(sql`0`),
    status: text()
      .notNull()
      .default(sql`'active'`),
    created_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
    updated_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.id] }),
    index("posts_idx0").on(t.scope, t.scope_ref, t.created_at.desc()),
    index("posts_idx1").on(t.score.desc(), t.created_at.desc()),
    index("posts_idx2").on(t.created_at.desc()),
    index("posts_idx3").on(t.author_id, t.created_at.desc()),
    index("posts_idx4").on(t.category, t.created_at.desc()),
  ],
);

export const comments = pgTable(
  "comments",
  {
    id: uuid()
      .notNull()
      .default(sql`gen_random_uuid()`),
    post_id: uuid()
      .notNull()
      .references((): AnyPgColumn => posts.id, { onDelete: "cascade" }),
    author_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id),
    parent_id: uuid().references((): AnyPgColumn => comments.id, {
      onDelete: "cascade",
    }),
    is_anonymous: boolean()
      .notNull()
      .default(sql`false`),
    content: text().notNull(),
    upvotes: integer()
      .notNull()
      .default(sql`0`),
    downvotes: integer()
      .notNull()
      .default(sql`0`),
    score: integer()
      .notNull()
      .default(sql`0`),
    status: text()
      .notNull()
      .default(sql`'active'`),
    created_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.id] }),
    index("comments_idx0").on(t.post_id, t.created_at),
    index("comments_idx1").on(t.parent_id),
    index("comments_idx2").on(t.post_id, t.score.desc()),
  ],
);

export const votes = pgTable(
  "votes",
  {
    id: uuid()
      .notNull()
      .default(sql`gen_random_uuid()`),
    user_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    target_type: text().notNull(),
    target_id: uuid().notNull(),
    value: smallint().notNull(),
    created_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
    updated_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.id] }),
    uniqueIndex("votes_idx0").on(t.user_id, t.target_type, t.target_id),
    index("votes_idx1").on(t.target_type, t.target_id),
  ],
);

export const reports = pgTable(
  "reports",
  {
    id: uuid()
      .notNull()
      .default(sql`gen_random_uuid()`),
    reporter_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id),
    target_type: text().notNull(),
    target_id: uuid().notNull(),
    reason: text().notNull(),
    details: text(),
    status: text()
      .notNull()
      .default(sql`'open'`),
    action: text(),
    created_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.id] }),
    uniqueIndex("reports_idx0").on(t.reporter_id, t.target_type, t.target_id),
    index("reports_idx1").on(t.status, t.created_at),
    index("reports_idx2").on(t.target_type, t.target_id, t.status),
  ],
);

export const confessions = pgTable(
  "confessions",
  {
    id: uuid()
      .notNull()
      .default(sql`gen_random_uuid()`),
    author_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id),
    content: text().notNull(),
    category: text()
      .notNull()
      .default(sql`'general'`),
    upvotes: integer()
      .notNull()
      .default(sql`0`),
    downvotes: integer()
      .notNull()
      .default(sql`0`),
    score: integer()
      .notNull()
      .default(sql`0`),
    status: text()
      .notNull()
      .default(sql`'active'`),
    created_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.id] }),
    index("confessions_idx0").on(t.score.desc()),
    index("confessions_idx1").on(t.created_at.desc()),
    index("confessions_idx2").on(t.category, t.score.desc()),
  ],
);

export const college_corner_questions = pgTable(
  "college_corner_questions",
  {
    id: uuid()
      .notNull()
      .default(sql`gen_random_uuid()`),
    author_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id),
    is_anonymous: boolean()
      .notNull()
      .default(sql`false`),
    title: text().notNull(),
    body: text().notNull(),
    status: text()
      .notNull()
      .default(sql`'open'`),
    hidden: boolean()
      .notNull()
      .default(sql`false`),
    upvotes: integer()
      .notNull()
      .default(sql`0`),
    downvotes: integer()
      .notNull()
      .default(sql`0`),
    score: integer()
      .notNull()
      .default(sql`0`),
    created_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.id] }),
    index("college_corner_questions_idx0").on(t.score.desc()),
    index("college_corner_questions_idx1").on(t.status, t.created_at.desc()),
    index("college_corner_questions_idx2").on(t.created_at.desc()),
  ],
);

export const college_corner_responses = pgTable(
  "college_corner_responses",
  {
    id: uuid()
      .notNull()
      .default(sql`gen_random_uuid()`),
    question_id: uuid()
      .notNull()
      .references((): AnyPgColumn => college_corner_questions.id, {
        onDelete: "cascade",
      }),
    responder_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id),
    is_official: boolean()
      .notNull()
      .default(sql`false`),
    content: text().notNull(),
    created_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.id] }),
    index("college_corner_responses_idx0").on(t.question_id, t.created_at),
  ],
);

export const friend_requests = pgTable(
  "friend_requests",
  {
    id: uuid()
      .notNull()
      .default(sql`gen_random_uuid()`),
    from_user_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    to_user_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    status: text()
      .notNull()
      .default(sql`'pending'`),
    created_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
    responded_at: timestamp({ withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.id] }),
    index("friend_requests_idx0").on(t.to_user_id, t.status),
    index("friend_requests_idx1").on(t.from_user_id, t.status),
    uniqueIndex("friend_requests_idx2")
      .on(t.from_user_id, t.to_user_id)
      .where(sql`${t.status}='pending'`),
  ],
);

export const friendships = pgTable(
  "friendships",
  {
    user_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    friend_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    created_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.user_id, t.friend_id] }),
    index("friendships_idx0").on(t.friend_id),
  ],
);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid()
      .notNull()
      .default(sql`gen_random_uuid()`),
    type: text().notNull(),
    name: text(),
    avatar_url: text(),
    created_by: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id),
    dm_key: text().unique(),
    created_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.id] }),
    index("conversations_idx0").on(t.created_at.desc()),
  ],
);

export const conversation_members = pgTable(
  "conversation_members",
  {
    conversation_id: uuid()
      .notNull()
      .references((): AnyPgColumn => conversations.id, { onDelete: "cascade" }),
    user_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    role: text()
      .notNull()
      .default(sql`'member'`),
    joined_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
    last_read_at: timestamp({ withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.conversation_id, t.user_id] }),
    index("conversation_members_idx0").on(t.user_id),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid()
      .notNull()
      .default(sql`gen_random_uuid()`),
    conversation_id: uuid()
      .notNull()
      .references((): AnyPgColumn => conversations.id, { onDelete: "cascade" }),
    sender_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id),
    content: text(),
    media_url: text(),
    created_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.id] }),
    index("messages_idx0").on(
      t.conversation_id,
      t.created_at.desc(),
      t.id.desc(),
    ),
  ],
);

export const matches = pgTable(
  "matches",
  {
    id: uuid()
      .notNull()
      .default(sql`gen_random_uuid()`),
    game_id: text().notNull(),
    room_code: text(),
    host_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id),
    status: text()
      .notNull()
      .default(sql`'finished'`),
    winner_id: uuid().references((): AnyPgColumn => users.id),
    started_at: timestamp({ withTimezone: true }),
    ended_at: timestamp({ withTimezone: true }),
    created_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.id] }),
    index("matches_idx0").on(t.game_id, t.ended_at.desc()),
  ],
);

export const match_players = pgTable(
  "match_players",
  {
    match_id: uuid()
      .notNull()
      .references((): AnyPgColumn => matches.id, { onDelete: "cascade" }),
    user_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id),
    score: integer()
      .notNull()
      .default(sql`0`),
    rank: integer(),
    stats: jsonb()
      .notNull()
      .default(sql`'{}'`),
  },
  (t) => [
    primaryKey({ columns: [t.match_id, t.user_id] }),
    index("match_players_idx0").on(t.user_id, t.match_id),
  ],
);

export const leaderboard_entries = pgTable(
  "leaderboard_entries",
  {
    user_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    game_id: text().notNull(),
    scope: text().notNull(),
    wins: integer()
      .notNull()
      .default(sql`0`),
    losses: integer()
      .notNull()
      .default(sql`0`),
    matches_played: integer()
      .notNull()
      .default(sql`0`),
    highest_score: integer()
      .notNull()
      .default(sql`0`),
    points: integer()
      .notNull()
      .default(sql`0`),
    rank: integer(),
    updated_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.user_id, t.game_id, t.scope] }),
    index("leaderboard_entries_idx0").on(
      t.game_id,
      t.scope,
      t.points.desc(),
      t.highest_score.desc(),
    ),
  ],
);

export const academic_records = pgTable(
  "academic_records",
  {
    user_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    semester: integer().notNull(),
    gpa: numeric({ precision: 4, scale: 2 }).notNull(),
    verified: boolean()
      .notNull()
      .default(sql`false`),
    updated_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.user_id, t.semester] }),
    index("academic_records_idx0").on(t.gpa.desc()),
  ],
);

export const badges = pgTable(
  "badges",
  {
    id: text().notNull(),
    name: text().notNull(),
    description: text(),
    icon: text(),
    color: text(),
    auto_rule: jsonb(),
  },
  (t) => [primaryKey({ columns: [t.id] })],
);

export const user_badges = pgTable(
  "user_badges",
  {
    user_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    badge_id: text()
      .notNull()
      .references((): AnyPgColumn => badges.id, { onDelete: "cascade" }),
    awarded_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
    expires_at: timestamp({ withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.user_id, t.badge_id] })],
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid()
      .notNull()
      .default(sql`gen_random_uuid()`),
    user_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    type: text().notNull(),
    payload: jsonb()
      .notNull()
      .default(sql`'{}'`),
    read_at: timestamp({ withTimezone: true }),
    created_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.id] }),
    index("notifications_idx0").on(t.user_id, t.created_at.desc()),
    index("notifications_idx1").on(t.user_id, t.read_at),
  ],
);

export const interest_tags = pgTable(
  "interest_tags",
  {
    id: text().notNull(),
    label: text().notNull(),
    category: text(),
  },
  (t) => [primaryKey({ columns: [t.id] })],
);

export const user_interests = pgTable(
  "user_interests",
  {
    user_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    tag_id: text()
      .notNull()
      .references((): AnyPgColumn => interest_tags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.user_id, t.tag_id] })],
);

export const tournaments = pgTable(
  "tournaments",
  {
    id: uuid()
      .notNull()
      .default(sql`gen_random_uuid()`),
    game_id: text().notNull(),
    name: text().notNull(),
    format: text().notNull(),
    team_size: integer()
      .notNull()
      .default(sql`'1'`),
    status: text()
      .notNull()
      .default(sql`'registration'`),
    created_by: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id),
    bracket: jsonb(),
    starts_at: timestamp({ withTimezone: true }),
    created_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [primaryKey({ columns: [t.id] })],
);

export const tournament_participants = pgTable(
  "tournament_participants",
  {
    tournament_id: uuid()
      .notNull()
      .references((): AnyPgColumn => tournaments.id, { onDelete: "cascade" }),
    user_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    team_id: uuid(),
    eliminated: boolean()
      .notNull()
      .default(sql`false`),
    final_rank: integer(),
  },
  (t) => [primaryKey({ columns: [t.tournament_id, t.user_id] })],
);

export const community_events = pgTable(
  "community_events",
  {
    id: uuid()
      .notNull()
      .default(sql`gen_random_uuid()`),
    user_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    points: integer().notNull(),
    created_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.id] }),
    index("community_events_idx0").on(t.created_at, t.user_id),
  ],
);

export const moderation_audit = pgTable(
  "moderation_audit",
  {
    id: uuid()
      .notNull()
      .default(sql`gen_random_uuid()`),
    actor_id: uuid()
      .notNull()
      .references((): AnyPgColumn => users.id),
    target_id: uuid().notNull(),
    action: text().notNull(),
    created_at: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [primaryKey({ columns: [t.id] })],
);
