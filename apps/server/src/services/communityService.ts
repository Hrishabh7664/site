import type { PoolClient } from 'pg';
import { pool } from '../db/clients.js';

export async function autoJoinDefaults(userId: string, branch: string, admissionYear: number, client?: PoolClient) {
  const db = client ?? pool;
  const slugs = ['campus', `branch-${branch}`, `year-${admissionYear}`];
  await db.query(`INSERT INTO communities(slug,name,type) VALUES($1,$2,'year') ON CONFLICT(slug) DO NOTHING`, [`year-${admissionYear}`, `Admission ${admissionYear}`]);
  const result = await db.query(`INSERT INTO community_memberships(community_id,user_id,auto_joined)
    SELECT id,$1,true FROM communities WHERE slug=ANY($2::text[])
    ON CONFLICT(community_id,user_id) DO NOTHING RETURNING community_id`, [userId, slugs]);
  return result.rowCount ?? 0;
}
