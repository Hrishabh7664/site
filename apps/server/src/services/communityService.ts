import type { PoolClient } from 'pg';
import { pool, redis } from '../db/clients.js';

export async function autoJoinDefaults(userId: string, branch: string|null, admissionYear: number|null, client?: PoolClient) {
  const db = client ?? pool;
  if(!branch||!admissionYear){
    await db.query(`DELETE FROM community_memberships m USING communities c WHERE m.community_id=c.id AND m.user_id=$1 AND c.type IN ('branch','year','division')`,[userId]);
    const joined=await db.query(`INSERT INTO community_memberships(community_id,user_id,auto_joined)
      SELECT id,$1,true FROM communities WHERE slug='campus' AND archived_at IS NULL
      ON CONFLICT(community_id,user_id) DO NOTHING RETURNING community_id`,[userId]);
    return joined.rowCount??0;
  }
  const academicStart=new Date().getUTCFullYear()-(new Date().getUTCMonth()<6?1:0);
  const calculated=academicStart-admissionYear+1;
  const academicYear=calculated>=1&&calculated<=8?calculated:null;
  const student=await db.query('SELECT division,academic_year AS "academicYear" FROM users WHERE id=$1',[userId]);
  const division=String(student.rows[0]?.division??'').trim();
  const divisionSlug=division.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  const slugs = ['campus', `branch-${branch}`, `year-${admissionYear}`];
  if(academicYear)slugs.push(`academic-year-${academicYear}`);
  if(academicYear&&divisionSlug)slugs.push(`division-${branch}-${academicYear}-${divisionSlug}`);
  if(student.rows[0]?.academicYear!==academicYear)await db.query('UPDATE users SET academic_year=$2 WHERE id=$1',[userId,academicYear]);
  await db.query(`INSERT INTO communities(slug,name,type,visibility) VALUES($1,$2,'year','private') ON CONFLICT(slug) DO NOTHING`, [`year-${admissionYear}`, `Admission ${admissionYear}`]);
  if(academicYear)await db.query("INSERT INTO communities(slug,name,type,visibility) VALUES($1,$2,'year','private') ON CONFLICT(slug) DO NOTHING",[`academic-year-${academicYear}`,`Year ${academicYear}`]);
  if(academicYear&&divisionSlug)await db.query("INSERT INTO communities(slug,name,type,visibility) VALUES($1,$2,'division','private') ON CONFLICT(slug) DO NOTHING",[`division-${branch}-${academicYear}-${divisionSlug}`,`${branch.toUpperCase()} Year ${academicYear} Division ${division}`]);
  await db.query(`DELETE FROM community_memberships m USING communities c WHERE m.community_id=c.id AND m.user_id=$1 AND m.auto_joined=true
    AND (c.slug LIKE 'academic-year-%' OR c.slug LIKE 'division-%') AND NOT (c.slug=ANY($2::text[]))`,[userId,slugs]);
  const result = await db.query(`INSERT INTO community_memberships(community_id,user_id,auto_joined)
    SELECT id,$1,true FROM communities WHERE slug=ANY($2::text[]) AND archived_at IS NULL
    ON CONFLICT(community_id,user_id) DO NOTHING RETURNING community_id`, [userId, slugs]);
  await db.query(`DELETE FROM community_memberships m USING academic_eligibility_overrides o
    WHERE m.community_id=o.community_id AND m.user_id=o.user_id AND o.user_id=$1 AND o.decision='deny'`,[userId]);
  await db.query(`INSERT INTO community_memberships(community_id,user_id,auto_joined)
    SELECT o.community_id,o.user_id,true FROM academic_eligibility_overrides o JOIN communities c ON c.id=o.community_id
    WHERE o.user_id=$1 AND o.decision='allow' AND c.archived_at IS NULL ON CONFLICT(community_id,user_id) DO NOTHING`,[userId]);
  return result.rowCount ?? 0;
}

function academicCacheKey(userId:string){const now=new Date();return `academic-memberships:${now.getUTCFullYear()-(now.getUTCMonth()<6?1:0)}:${userId}`;}
export async function ensureAcademicMemberships(userId:string){
  const key=academicCacheKey(userId);
  if(await redis.get(key))return;
  const found=await pool.query('SELECT branch,admission_year FROM users WHERE id=$1 AND (email_verified_at IS NOT NULL OR access_approved_at IS NOT NULL)',[userId]);
  if(!found.rowCount)return;
  await autoJoinDefaults(userId,found.rows[0].branch,found.rows[0].admission_year);
  await redis.set(key,'1','EX',3600);
}

export async function invalidateAcademicMemberships(userId:string){await redis.del(academicCacheKey(userId));}
