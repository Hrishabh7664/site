import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { pool } from './db/clients.js';
import { session } from './auth.js';
import { ensureAcademicMemberships } from './services/communityService.js';

const types = ['college_wide','branch','year','division','interest','technical','custom'] as const;
const createSchema = z.object({ name: z.string().trim().min(3).max(80), description: z.string().trim().max(1000).default(''), type: z.enum(types), visibility: z.enum(['public','private']).default('public') }).strict();
const editSchema = z.object({ description: z.string().trim().max(1000).optional(), visibility: z.enum(['public','private']).optional() }).strict();
const slug = (name: string) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,60) || 'community';
const privileged = new Set(['college_rep','admin','super_admin']);
function fail(reply: FastifyReply, status: number, code: string) { return reply.code(status).send({error:{code,message:code.replaceAll('_',' ')}}); }
async function viewer(app: FastifyInstance, request: FastifyRequest, reply: FastifyReply) {
  const account = await session(app, request);
  if (!account) { fail(reply,401,'UNAUTHORIZED'); return null; }
  await ensureAcademicMemberships(account.id);
  const row = await pool.query('SELECT role FROM users WHERE id=$1',[account.id]);
  return { id:account.id, role:row.rows[0]?.role as string };
}
async function communityWithMembership(communitySlug:string,userId:string) {
  const found = await pool.query(`SELECT c.id,c.slug,c.name,c.description,c.type,c.visibility,c.created_at AS "createdAt",
    (SELECT count(*)::int FROM community_memberships WHERE community_id=c.id) AS "memberCount",
    m.role AS "viewerRole",m.auto_joined AS "autoJoined"
    FROM communities c LEFT JOIN community_memberships m ON m.community_id=c.id AND m.user_id=$2 WHERE c.slug=$1 AND c.archived_at IS NULL`,[communitySlug,userId]);
  return found.rows[0];
}
function canSee(community:any) { return community.visibility==='public'||Boolean(community.viewerRole); }
function cursorDecode(value:unknown) {
  if (typeof value !== 'string') return null;
  try { return z.string().uuid().parse(Buffer.from(value,'base64url').toString('utf8')); }
  catch { return false; }
}

export function communityRoutes(app:FastifyInstance) {
  app.get('/api/communities',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const parsed=z.object({type:z.enum(types).optional(),q:z.string().trim().max(80).optional()}).safeParse(request.query);
    if(!parsed.success)return fail(reply,400,'INVALID_TYPE');
    const rows=await pool.query(`SELECT c.id,c.slug,c.name,c.description,c.type,c.visibility,c.created_at AS "createdAt",
      (SELECT count(*)::int FROM community_memberships WHERE community_id=c.id) AS "memberCount",
      m.role AS "viewerRole",m.auto_joined AS "autoJoined"
      FROM communities c LEFT JOIN community_memberships m ON m.community_id=c.id AND m.user_id=$1
      WHERE c.archived_at IS NULL AND (c.visibility='public' OR m.id IS NOT NULL) AND ($2::text IS NULL OR c.type=$2)
        AND ($3::text IS NULL OR position(lower($3) in lower(c.name))>0 OR position(lower($3) in lower(c.description))>0)
      ORDER BY CASE WHEN c.type='college_wide' THEN 0 ELSE 1 END,c.name`,[user.id,parsed.data.type??null,parsed.data.q||null]);
    return {items:rows.rows};
  });

  app.get('/api/communities/:slug',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const community=await communityWithMembership((request.params as {slug:string}).slug,user.id);
    if(!community)return fail(reply,404,'COMMUNITY_NOT_FOUND');
    if(!canSee(community))return fail(reply,403,'COMMUNITY_PRIVATE');
    const preview=await pool.query(`SELECT u.id,u.visible_name AS "visibleName",u.avatar_url AS "avatarUrl" FROM community_memberships m JOIN users u ON u.id=m.user_id
      WHERE m.community_id=$1 AND (u.privacy_profile='college' OR u.id=$2 OR (u.privacy_profile='friends' AND EXISTS(SELECT 1 FROM friendships f WHERE f.user_low=least(u.id,$2::uuid) AND f.user_high=greatest(u.id,$2::uuid))))
      AND (u.id=$2 OR NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=u.id) OR (b.blocker_id=u.id AND b.blocked_id=$2)))
      ORDER BY m.joined_at,m.id LIMIT 10`,[community.id,user.id]);
    return {...community,members:preview.rows};
  });

  app.post('/api/communities/:slug/report',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const body=z.object({reason:z.string().trim().min(3).max(500)}).strict().safeParse(request.body);if(!body.success)return fail(reply,400,'INVALID_REASON');
    const group=await communityWithMembership((request.params as {slug:string}).slug,user.id);if(!group||!canSee(group))return fail(reply,404,'COMMUNITY_NOT_FOUND');
    await pool.query('INSERT INTO community_reports(community_id,reporter_id,reason) VALUES($1,$2,$3) ON CONFLICT(community_id,reporter_id) DO UPDATE SET reason=excluded.reason,created_at=now()',[group.id,user.id,body.data.reason]);return reply.code(202).send({ok:true});
  });

  app.post('/api/communities',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const parsed=createSchema.safeParse(request.body);if(!parsed.success)return fail(reply,400,'INVALID_INPUT');
    const {name,description,type,visibility}=parsed.data;
    if(['college_wide','branch','year','division'].includes(type))return fail(reply,403,'ACADEMIC_COMMUNITY_MANAGED');
    const base=slug(name);
    for(let suffix=1;suffix<=100;suffix++){
      const client=await pool.connect();
      try {
        await client.query('BEGIN');
        const candidate=suffix===1?base:`${base.slice(0,55)}-${suffix}`;
        const created=await client.query('INSERT INTO communities(slug,name,description,type,visibility,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,slug,name,description,type,visibility,created_at AS "createdAt"',[candidate,name,description,type,visibility,user.id]);
        await client.query("INSERT INTO community_memberships(community_id,user_id,role) VALUES($1,$2,'admin')",[created.rows[0].id,user.id]);
        await client.query('COMMIT');return reply.code(201).send({...created.rows[0],memberCount:1,viewerRole:'admin',autoJoined:false});
      } catch(error:any) { await client.query('ROLLBACK'); if(error?.code!=='23505')throw error; }
      finally {client.release();}
    }
    return fail(reply,409,'SLUG_UNAVAILABLE');
  });

  app.post('/api/communities/:slug/join',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const community=await communityWithMembership((request.params as {slug:string}).slug,user.id);
    if(!community)return fail(reply,404,'COMMUNITY_NOT_FOUND');
    if(community.viewerRole)return fail(reply,409,'ALREADY_MEMBER');
    if(['branch','year','division'].includes(community.type))return fail(reply,403,'ACADEMIC_MEMBERSHIP_MANAGED');
    if(community.visibility==='private')return fail(reply,403,'COMMUNITY_PRIVATE');
    try { await pool.query('INSERT INTO community_memberships(community_id,user_id) VALUES($1,$2)',[community.id,user.id]); }
    catch(error:any) { if(error?.code==='23505')return fail(reply,409,'ALREADY_MEMBER'); throw error; }
    return reply.code(201).send({ok:true});
  });

  app.post('/api/communities/:slug/leave',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const community=await communityWithMembership((request.params as {slug:string}).slug,user.id);
    if(!community)return fail(reply,404,'COMMUNITY_NOT_FOUND');
    if(!community.viewerRole)return fail(reply,409,'NOT_MEMBER');
    if(community.autoJoined||['branch','year','division'].includes(community.type))return reply.code(400).send({error:{code:'AUTO_JOINED',message:'Cannot leave an academic community'}});
    await pool.query('DELETE FROM community_memberships WHERE community_id=$1 AND user_id=$2',[community.id,user.id]);
    return {ok:true};
  });

  app.get('/api/communities/:slug/members',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const community=await communityWithMembership((request.params as {slug:string}).slug,user.id);
    if(!community)return fail(reply,404,'COMMUNITY_NOT_FOUND');
    if(!canSee(community))return fail(reply,403,'COMMUNITY_PRIVATE');
    const parsed=z.object({cursor:z.string().optional(),limit:z.coerce.number().int().min(1).max(50).default(20)}).safeParse(request.query);
    if(!parsed.success)return fail(reply,400,'INVALID_CURSOR');
    const cursor=cursorDecode(parsed.data.cursor);if(cursor===false)return fail(reply,400,'INVALID_CURSOR');
    const found=await pool.query(`SELECT u.id,u.visible_name AS "visibleName",u.avatar_url AS "avatarUrl",m.role,m.joined_at AS "joinedAt",m.id AS "membershipId"
      FROM community_memberships m JOIN users u ON u.id=m.user_id
      WHERE m.community_id=$1 AND (u.privacy_profile='college' OR u.id=$2 OR (u.privacy_profile='friends' AND EXISTS(SELECT 1 FROM friendships f WHERE f.user_low=least(u.id,$2::uuid) AND f.user_high=greatest(u.id,$2::uuid))))
        AND (u.id=$2 OR NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=u.id) OR (b.blocker_id=u.id AND b.blocked_id=$2)))
        AND ($3::uuid IS NULL OR (m.joined_at,m.id)>(SELECT joined_at,id FROM community_memberships WHERE id=$3::uuid))
      ORDER BY m.joined_at,m.id LIMIT $4`,[community.id,user.id,cursor,parsed.data.limit+1]);
    const page=found.rows.slice(0,parsed.data.limit);
    const last=page.at(-1);
    return {items:page.map(({membershipId,...item})=>item),nextCursor:found.rows.length>parsed.data.limit&&last?Buffer.from(last.membershipId).toString('base64url'):null};
  });

  app.patch('/api/communities/:slug',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const community=await communityWithMembership((request.params as {slug:string}).slug,user.id);
    if(!community)return fail(reply,404,'COMMUNITY_NOT_FOUND');
    if(!['moderator','admin'].includes(community.viewerRole)&&!privileged.has(user.role)&&!(community.slug==='tech-hub'&&user.role==='tech_club_admin'))return fail(reply,403,'ROLE_REQUIRED');
    const parsed=editSchema.safeParse(request.body);if(!parsed.success)return fail(reply,400,'INVALID_INPUT');
    if(['branch','year','division'].includes(community.type)&&parsed.data.visibility==='public')return fail(reply,403,'ACADEMIC_COMMUNITY_PRIVATE');
    const result=await pool.query('UPDATE communities SET description=COALESCE($2,description),visibility=COALESCE($3,visibility) WHERE id=$1 RETURNING id,slug,name,description,type,visibility',[community.id,parsed.data.description??null,parsed.data.visibility??null]);
    return result.rows[0];
  });

  app.patch('/api/communities/:slug/members/:userId',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const community=await communityWithMembership((request.params as {slug:string;userId:string}).slug,user.id);
    if(!community)return fail(reply,404,'COMMUNITY_NOT_FOUND');
    if(community.viewerRole!=='admin'&&!privileged.has(user.role)&&!(community.slug==='tech-hub'&&user.role==='tech_club_admin'))return fail(reply,403,'ROLE_REQUIRED');
    const parsed=z.object({role:z.enum(['member','moderator'])}).strict().safeParse(request.body);
    if(!parsed.success)return fail(reply,400,'INVALID_ROLE');
    const target=(request.params as {userId:string}).userId;
    if(!z.string().uuid().safeParse(target).success)return fail(reply,400,'INVALID_USER');
    const updated=await pool.query("UPDATE community_memberships SET role=$3 WHERE community_id=$1 AND user_id=$2 AND role<>'admin' RETURNING id",[community.id,target,parsed.data.role]);
    if(!updated.rowCount)return fail(reply,404,'MEMBER_NOT_FOUND');
    return {ok:true};
  });

  app.delete('/api/communities/:slug/members/:userId',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const {slug,userId}=request.params as {slug:string;userId:string};if(slug!=='tech-hub')return fail(reply,404,'COMMUNITY_NOT_FOUND');
    const group=await communityWithMembership(slug,user.id);if(!group)return fail(reply,404,'COMMUNITY_NOT_FOUND');
    if(group.viewerRole!=='admin'&&!privileged.has(user.role)&&user.role!=='tech_club_admin')return fail(reply,403,'ROLE_REQUIRED');
    if(!z.string().uuid().safeParse(userId).success)return fail(reply,400,'INVALID_USER');
    const removed=await pool.query("DELETE FROM community_memberships WHERE community_id=$1 AND user_id=$2 AND role<>'admin' RETURNING id",[group.id,userId]);
    if(!removed.rowCount)return fail(reply,404,'MEMBER_NOT_FOUND');return {ok:true};
  });

  app.post('/api/communities/:slug/invite',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const community=await communityWithMembership((request.params as {slug:string}).slug,user.id);
    if(!community)return fail(reply,404,'COMMUNITY_NOT_FOUND');
    if(community.viewerRole!=='admin'&&!privileged.has(user.role)&&!(community.slug==='tech-hub'&&user.role==='tech_club_admin'))return fail(reply,403,'ROLE_REQUIRED');
    if(['branch','year','division'].includes(community.type))return fail(reply,403,'ACADEMIC_MEMBERSHIP_MANAGED');
    const parsed=z.object({userId:z.string().uuid()}).safeParse(request.body);if(!parsed.success)return fail(reply,400,'INVALID_USER');
    const exists=await pool.query('SELECT 1 FROM users WHERE id=$1',[parsed.data.userId]);if(!exists.rowCount)return fail(reply,404,'USER_NOT_FOUND');
    const added=await pool.query('INSERT INTO community_memberships(community_id,user_id) VALUES($1,$2) ON CONFLICT(community_id,user_id) DO NOTHING RETURNING id',[community.id,parsed.data.userId]);
    if(!added.rowCount)return fail(reply,409,'ALREADY_MEMBER');
    return reply.code(201).send({ok:true});
  });
}
