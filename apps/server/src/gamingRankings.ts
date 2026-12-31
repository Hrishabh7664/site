import type { FastifyInstance } from 'fastify';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { session } from './auth.js';
import { pool, redis } from './db/clients.js';

const filters = z.object({
  game: z.enum(['overall', 'slither', 'paperio', 'chess', 'tankwars']).default('overall'),
  scope: z.enum(['college', 'branch', 'friends']).default('college'),
  period: z.enum(['daily', 'weekly', 'monthly', 'all']).default('all'),
  branch: z.string().trim().min(1).max(40).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
  offset: z.coerce.number().int().min(0).max(10000).default(0),
}).strict();
type Filters = z.infer<typeof filters>;
const cacheCap = 2000;

export async function lockGamingRankings(client: PoolClient) {
  await client.query('SELECT revision FROM gaming_rankings_revision WHERE singleton FOR UPDATE');
}

export async function updateGamingRankings(client: PoolClient, options: { chessMatch?: string; replayChess?: boolean } = {}) {
  if (options.replayChess) await client.query('SELECT rebuild_gaming_chess_elo()');
  else if (options.chessMatch) await client.query('SELECT apply_gaming_chess_elo($1)', [options.chessMatch]);
  await client.query('UPDATE gaming_rankings_revision SET revision = revision + 1 WHERE singleton');
}

function periodStart(period: Filters['period']) {
  if (period === 'all') return null;
  const now = new Date();
  now.setUTCHours(0, 0, 0, 0);
  if (period === 'monthly') now.setUTCDate(1);
  if (period === 'weekly') now.setUTCDate(now.getUTCDate() - (now.getUTCDay() + 6) % 7);
  return now.toISOString();
}

const aggregate = `SELECT user_id, count(*)::int AS matches,
    count(*) FILTER (WHERE outcome='win')::int AS wins,
    count(*) FILTER (WHERE outcome='loss')::int AS losses,
    count(*) FILTER (WHERE outcome='draw')::int AS draws,
    round(100.0 * count(*) FILTER (WHERE outcome='win') / count(*), 1)::float8 AS win_percentage,
    max(score)::float8 AS highest_score, sum(score)::float8 AS total_score,
    sum(CASE outcome WHEN 'win' THEN 3 WHEN 'draw' THEN 1 ELSE 0 END)::int AS points
  FROM gaming_ranked_results
  WHERE ($1='overall' OR game_id=$1) AND ($2::timestamptz IS NULL OR ended_at >= $2)
  GROUP BY user_id`;

async function rankingMetrics(game: Filters['game'], start: string | null) {
  // Cache numeric metrics only. Every response applies current profile permissions in PostgreSQL.
  let cacheKey: string;
  try {
    if (redis.status !== 'ready') return null;
    const version = await pool.query('SELECT revision FROM gaming_rankings_revision WHERE singleton');
    cacheKey = `guild:gaming-rankings:v1:${version.rows[0].revision}:${game}:${start ?? 'all'}`;
    const cached = await redis.get(cacheKey);
    if (cached) return cached === 'large' ? null : cached;
  } catch {
    return null;
  }
  const { rows } = await pool.query(`${aggregate} LIMIT ${cacheCap + 1}`, [game, start]);
  const data = rows.length <= cacheCap ? JSON.stringify(rows) : 'large';
  try { await redis.set(cacheKey, data, 'EX', 60); } catch { /* PostgreSQL can serve the rankings independently. */ }
  return data === 'large' ? null : data;
}

export async function listGamingRankings(viewerId: string, options: Filters) {
  const { game, scope, branch, limit, offset, period } = options;
  const start = periodStart(period);
  const cached = await rankingMetrics(game, start);
  const metrics = cached === null ? aggregate : `SELECT * FROM jsonb_to_recordset($3::jsonb) AS stats(
    user_id uuid, matches int, wins int, losses int, draws int, win_percentage float8,
    highest_score float8, total_score float8, points int)`;
  const sort = game === 'chess' && period === 'all' ? 'coalesce(c.rating, 1200) DESC,' : '';
  const { rows } = await pool.query(`WITH parameters AS (SELECT $2::timestamptz, $3::jsonb),
    stats AS (${metrics}),
    viewer AS (SELECT branch FROM users WHERE id=$4),
    eligible AS (
      SELECT u.id, u.visible_name AS "visibleName", u.avatar_url AS "avatarUrl", guild_primary_flair(u.id,u.flair) AS flair, u.username,
        s.matches, s.wins, s.losses, s.draws, s.win_percentage AS "winPercentage",
        s.highest_score AS "highestScore", s.total_score AS "totalScore", s.points,
        CASE WHEN $1='chess' THEN c.rating ELSE NULL END AS rating,
        row_number() OVER (ORDER BY ${sort} s.points DESC, s.win_percentage DESC, s.wins DESC, u.id)::int AS position
      FROM stats s JOIN users u ON u.id=s.user_id CROSS JOIN viewer v
      LEFT JOIN gaming_chess_ratings c ON c.user_id=s.user_id AND $1='chess'
      LEFT JOIN friendships f ON f.user_low=least(u.id,$4::uuid) AND f.user_high=greatest(u.id,$4::uuid)
      WHERE u.email_verified_at IS NOT NULL AND u.role<>'super_admin'
        AND u.visible_name IS NOT NULL AND u.banned_at IS NULL
        AND (u.suspended_until IS NULL OR u.suspended_until<=now())
        AND (u.id=$4 OR u.privacy_profile='college' OR (u.privacy_profile='friends' AND f.user_low IS NOT NULL))
        AND NOT EXISTS (SELECT 1 FROM user_blocks b
          WHERE (b.blocker_id=$4 AND b.blocked_id=u.id) OR (b.blocked_id=$4 AND b.blocker_id=u.id))
        AND ($5<>'branch' OR lower(u.branch)=lower(coalesce($6::text,v.branch)))
        AND ($5<>'friends' OR u.id=$4 OR f.user_low IS NOT NULL)
    )
    SELECT * FROM eligible ORDER BY position LIMIT $7 OFFSET $8`,
  [game, start, cached, viewerId, scope, branch ?? null, limit + 1, offset]);
  return { items: rows.slice(0, limit), nextOffset: rows.length > limit && offset + limit <= 10000 ? offset + limit : null };
}

export function gamingRankingRoutes(app: FastifyInstance) {
  app.get('/api/leaderboards/gaming', async (request, reply) => {
    const viewer = await session(app, request);
    if (!viewer) return reply.code(401).send({ error: { code: 'UNAUTHORIZED' } });
    const parsed = filters.safeParse(request.query);
    if (!parsed.success || parsed.data.branch && parsed.data.scope !== 'branch') {
      return reply.code(400).send({ error: { code: 'INVALID_LEADERBOARD_FILTER' } });
    }
    reply.header('Cache-Control', 'private, no-store');
    return listGamingRankings(viewer.id, parsed.data);
  });
}
