import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { pool } from './db/clients.js';
import { session } from './auth.js';
import { blocked, friends } from './socialGraph.js';
import { isVisibleNameConflict } from './services/studentIdentity.js';
import { autoJoinDefaults, invalidateAcademicMemberships } from './services/communityService.js';

const idSchema = z.string().uuid();
const tag = z.string().trim().min(1).max(40);
const sgpa = z.number().finite().min(0).max(10).refine(value => Math.abs(value * 100 - Math.round(value * 100)) < 1e-8);
const patchSchema = z.object({
  visibleName: z.string().min(3).max(20).regex(/^\S(?:.*\S)?$/).optional(),
  division: z.string().trim().max(40).regex(/^[a-zA-Z0-9]+(?:[ -][a-zA-Z0-9]+)*$/).nullable().optional(),
  bio: z.string().max(500).nullable().optional(),
  interests: z.array(tag).max(20).optional(),
  skills: z.array(tag).max(20).optional(),
  latestSgpa: sgpa.nullable().optional(),
  latestSgpaSemester: z.number().int().min(1).max(16).nullable().optional(),
  privacyProfile: z.enum(['college', 'friends', 'private']).optional(),
  discoverByName: z.boolean().optional()
}).strict().superRefine((value, context) => {
  if ('latestSgpa' in value || 'latestSgpaSemester' in value) {
    if (!('latestSgpa' in value) || !('latestSgpaSemester' in value) || (value.latestSgpa === null) !== (value.latestSgpaSemester === null)) {
      context.addIssue({ code: 'custom', path: ['latestSgpa'], message: 'SGPA and semester must be set or cleared together.' });
    }
  }
});

const ownSelect = `SELECT id,email,name,username,visible_name AS "visibleName",avatar_url AS "avatarUrl",guild_primary_flair(id,flair) AS flair,branch,admission_year AS "admissionYear",academic_year AS "academicYear",division,bio,interests,skills,latest_sgpa::float8 AS "latestSgpa",latest_sgpa_semester AS "latestSgpaSemester",privacy_profile AS "privacyProfile",role,discover_by_name AS "discoverByName",email_verified_at IS NOT NULL AS "emailVerified",access_approved_at IS NOT NULL AS "legacyApproved" ,EXISTS (SELECT 1 FROM academic_campus_elite e WHERE e.user_id=users.id) AS "campusElite",ARRAY(SELECT a.label FROM active_achievements a WHERE a.user_id=users.id ORDER BY a.priority DESC) AS achievements FROM users WHERE id=$1`;
const publicSelect = `SELECT id,username,visible_name AS "visibleName",avatar_url AS "avatarUrl",guild_primary_flair(id,flair) AS flair,branch,admission_year AS "admissionYear",academic_year AS "academicYear",division,bio,interests,skills,NULL::float8 AS "latestSgpa",NULL::smallint AS "latestSgpaSemester",privacy_profile AS "privacyProfile",EXISTS (SELECT 1 FROM academic_campus_elite e WHERE e.user_id=users.id) AS "campusElite",ARRAY(SELECT a.label FROM active_achievements a WHERE a.user_id=users.id ORDER BY a.priority DESC) AS achievements FROM users WHERE id=$1 AND (email_verified_at IS NOT NULL OR access_approved_at IS NOT NULL)`;
const columns = { visibleName: 'visible_name', division: 'division', bio: 'bio', interests: 'interests', skills: 'skills', latestSgpa: 'latest_sgpa', latestSgpaSemester: 'latest_sgpa_semester', privacyProfile: 'privacy_profile', discoverByName: 'discover_by_name' } as const;

function failure(reply: FastifyReply, status: number, code: string, field?: string) {
  return reply.code(status).send({ error: { code, message: field ? `Invalid ${field}.` : code.replaceAll('_', ' '), ...(field ? { field } : {}) } });
}
async function identity(app: FastifyInstance, request: FastifyRequest, reply: FastifyReply) {
  const account = await session(app, request);
  if (!account) { failure(reply, 401, 'UNAUTHORIZED'); return null; }
  return account;
}

export function profileRoutes(app: FastifyInstance) {
  app.get('/api/profile/me', async (request, reply) => {
    const account = await identity(app, request, reply);
    if (!account) return reply;
    const found = await pool.query(ownSelect, [account.id]);
    return found.rows[0];
  });

  app.get('/api/profile/me/export', async (request, reply) => {
    reply.header('cache-control', 'private, no-store');
    const account = await identity(app, request, reply);
    if (!account) return reply;
    const query = z.object({
      section: z.enum(['profile', 'posts', 'comments', 'messages']).default('profile'),
      after: idSchema.optional(),
    }).strict().safeParse(request.query);
    if (!query.success) return failure(reply, 400, 'INVALID_FIELD', 'export query');
    const { section, after } = query.data;
    if (section === 'profile') {
      const [profile, academics] = await Promise.all([
        pool.query(ownSelect, [account.id]),
        pool.query(`SELECT semester,sgpa::float8 AS sgpa,status,ranking_consent AS "rankingConsent"
          FROM academic_records WHERE user_id=$1 ORDER BY semester`, [account.id]),
      ]);
      return { version: 1, section, profile: profile.rows[0], academics: academics.rows, nextCursor: null };
    }

    const statements = {
      posts: `SELECT p.id,p.kind,p.body,p.anonymous,p.created_at AS "createdAt" FROM posts p
        WHERE p.deleted_at IS NULL AND (p.author_id=$1 OR EXISTS (
          SELECT 1 FROM anonymous_post_authors a WHERE a.post_id=p.id AND a.user_id=$1))
          AND ($2::uuid IS NULL OR p.id>$2)`,
      comments: `SELECT c.id,c.post_id AS "postId",c.body,c.anonymous,c.created_at AS "createdAt" FROM post_comments c
        JOIN posts p ON p.id=c.post_id AND p.deleted_at IS NULL
        WHERE c.deleted_at IS NULL AND (c.author_id=$1 OR EXISTS (
          SELECT 1 FROM anonymous_comment_authors a WHERE a.comment_id=c.id AND a.user_id=$1))
          AND ($2::uuid IS NULL OR c.id>$2)`,
      messages: `SELECT m.id,m.kind,m.body,m.created_at AS "createdAt" FROM messages m
        WHERE m.deleted_at IS NULL AND m.sender_id=$1 AND ($2::uuid IS NULL OR m.id>$2)`,
    } as const;
    const result = await pool.query(statements[section] + ' ORDER BY id LIMIT 101', [account.id, after ?? null]);
    const items = result.rows.slice(0, 100);
    return { version: 1, section, items, nextCursor: result.rows.length > 100 ? items.at(-1)?.id : null };
  });

  app.get('/api/profile/search', async (request, reply) => {
    const account = await identity(app, request, reply);
    if (!account) return reply;
    const parsed = z.object({ q: z.string().trim().min(2).max(80) }).safeParse(request.query);
    if (!parsed.success) return failure(reply, 400, 'INVALID_FIELD', 'q');
    const found = await pool.query(`SELECT id,username,visible_name AS "visibleName",guild_primary_flair(id,flair) AS flair,branch,admission_year AS "admissionYear",avatar_url AS "avatarUrl" FROM users
      WHERE (email_verified_at IS NOT NULL OR access_approved_at IS NOT NULL)
        AND (id=$2 OR privacy_profile='college' OR (privacy_profile='friends' AND EXISTS(SELECT 1 FROM friendships f WHERE f.user_low=least(users.id,$2::uuid) AND f.user_high=greatest(users.id,$2::uuid))))
        AND (id=$2 OR NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=users.id) OR (b.blocker_id=users.id AND b.blocked_id=$2)))
        AND (position(lower($1) in lower(coalesce(visible_name,'')))>0 OR position(lower($1) in lower(username))>0 OR (discover_by_name AND position(lower($1) in lower(coalesce(name,'')))>0))
      ORDER BY lower(visible_name),id LIMIT 20`, [parsed.data.q, account.id]);
    return { items: found.rows };
  });

  app.get('/api/profile/:userId', async (request, reply) => {
    const account = await identity(app, request, reply);
    if (!account) return reply;
    const userId = (request.params as { userId: string }).userId;
    if (!idSchema.safeParse(userId).success) return failure(reply, 400, 'INVALID_FIELD', 'userId');
    if (userId === account.id) return (await pool.query(ownSelect, [account.id])).rows[0];
    if (await blocked(account.id,userId)) return failure(reply, 403, 'PROFILE_UNAVAILABLE');
    const found = await pool.query(publicSelect, [userId]);
    const row = found.rows[0];
    if (!row) return failure(reply, 404, 'PROFILE_NOT_FOUND');
    if (row.privacyProfile === 'private' || (row.privacyProfile === 'friends' && !await friends(account.id,userId))) return failure(reply, 403, 'PROFILE_PRIVATE');
    const { privacyProfile: _, ...visible } = row;
    return visible;
  });

  app.patch('/api/profile/me', async (request, reply) => {
    const account = await identity(app, request, reply);
    if (!account) return reply;
    const parsed = patchSchema.safeParse(request.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = issue?.code === 'unrecognized_keys' ? issue.keys[0] : issue?.path[0]?.toString();
      return failure(reply, 400, 'INVALID_FIELD', field ?? 'profile');
    }
    if('division' in parsed.data||'latestSgpa' in parsed.data||'latestSgpaSemester' in parsed.data){
      const identity=await pool.query('SELECT branch,admission_year FROM users WHERE id=$1',[account.id]);
      if(!identity.rows[0]?.branch||!identity.rows[0]?.admission_year)return failure(reply,403,'ACADEMIC_FIELDS_UNAVAILABLE');
    }
    const entries = Object.entries(parsed.data) as Array<[keyof typeof columns, unknown]>;
    if (!entries.length) return (await pool.query(ownSelect, [account.id])).rows[0];
    const setters = entries.map(([key], index) => `${columns[key]}=$${index + 2}`).join(',');
    const client=await pool.connect();try{await client.query('BEGIN');
      await client.query(`UPDATE users SET ${setters} WHERE id=$1`, [account.id, ...entries.map(([, value]) => value)]);
      if('division' in parsed.data){const identity=await client.query('SELECT branch,admission_year FROM users WHERE id=$1',[account.id]);await autoJoinDefaults(account.id,identity.rows[0].branch,identity.rows[0].admission_year,client);}
      if(parsed.data.privacyProfile&&parsed.data.privacyProfile!=='college')await client.query('UPDATE discovery_preferences SET opt_in=false,updated_at=now() WHERE user_id=$1',[account.id]);
      await client.query('COMMIT');
      if('division' in parsed.data)await invalidateAcademicMemberships(account.id);
    }catch(cause){await client.query('ROLLBACK');if(isVisibleNameConflict(cause))return reply.code(409).send({error:{code:'VISIBLE_NAME_TAKEN',message:'Visible name is already in use.',field:'visibleName'}});throw cause;}finally{client.release();}
    return (await pool.query(ownSelect, [account.id])).rows[0];
  });
}
