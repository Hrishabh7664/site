import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { pool } from './db/clients.js';
import { session } from './auth.js';
import { notify } from './notifications.js';

const uuid=z.string().uuid();
const category=z.enum(['software','cloud_devops','cybersecurity','ai','robotics','game_development','open_source','hackathons']);
const format=z.enum(['discussion','project','team','resource','mentorship','event','announcement']);
const github=z.string().url().max(300).refine(value=>{try{const parsed=new URL(value);return parsed.protocol==='https:'&&parsed.hostname==='github.com'&&parsed.pathname.split('/').filter(Boolean).length>=2;}catch{return false;}});
export const techItemInput=z.object({body:z.string().trim().min(1).max(10000),category,format,githubUrl:github.nullable().optional(),eventAt:z.iso.datetime({offset:true}).nullable().optional(),teamSize:z.number().int().min(2).max(25).nullable().optional()}).strict().superRefine((value,context)=>{
  if((value.format==='event')!==Boolean(value.eventAt))context.addIssue({code:'custom',message:'Event date is required only for events'});
  if((value.format==='team')!==Boolean(value.teamSize))context.addIssue({code:'custom',message:'Team size is required only for team formation'});
});
function fail(reply:FastifyReply,status:number,code:string){return reply.code(status).send({error:{code,message:code.replaceAll('_',' ')}});}
async function actor(app:FastifyInstance,request:FastifyRequest,reply:FastifyReply){const account=await session(app,request);if(!account){fail(reply,401,'UNAUTHORIZED');return null;}const found=await pool.query('SELECT role FROM users WHERE id=$1',[account.id]);return {id:account.id,role:String(found.rows[0]?.role??'student')};}
async function community(userId:string){const found=await pool.query(`SELECT c.id,m.role FROM communities c LEFT JOIN community_memberships m ON m.community_id=c.id AND m.user_id=$1 WHERE c.slug='tech-hub' AND c.archived_at IS NULL`,[userId]);return found.rows[0] as {id:string;role:string|null}|undefined;}
function isAdmin(role:string){return role==='super_admin';}
function decode(raw:unknown){if(raw===undefined)return null;if(typeof raw!=='string')return false;try{return uuid.parse(Buffer.from(raw,'base64url').toString());}catch{return false;}}
function encode(id:string){return Buffer.from(id).toString('base64url');}
export async function insertTechItem(client:PoolClient,communityId:string,authorId:string,value:z.infer<typeof techItemInput>){
  const created=await client.query("INSERT INTO posts(author_id,community_id,kind,body) VALUES($1,$2,'text',$3) RETURNING id",[authorId,communityId,value.body]);
  const id=created.rows[0].id as string;
  await client.query('INSERT INTO tech_hub_items(post_id,category,format,github_url,event_at,team_size) VALUES($1,$2,$3,$4,$5,$6)',[id,value.category,value.format,value.githubUrl??null,value.eventAt??null,value.teamSize??null]);
  return id;
}
async function detail(id:string,user:{id:string;role:string}){
  const found=await pool.query(`SELECT p.id,p.body,p.created_at AS "createdAt",p.updated_at AS "updatedAt",p.author_id AS "authorId",
    CASE WHEN u.privacy_profile='private' THEN NULL ELSE u.visible_name END AS "authorName",
    CASE WHEN u.privacy_profile='private' THEN NULL ELSE guild_primary_flair(u.id,u.flair) END AS "authorFlair",
    t.category,t.format,t.github_url AS "githubUrl",t.event_at AS "eventAt",t.team_size AS "teamSize",
    t.format IN ('project','resource') AND EXISTS(SELECT 1 FROM technical_reputation_approvals a WHERE a.post_id=p.id) AS "showcaseApproved",
    (SELECT coalesce(sum(v.value),0)::int FROM post_votes v WHERE v.post_id=p.id) AS score,
    (SELECT count(*)::int FROM post_comments pc WHERE pc.post_id=p.id AND pc.deleted_at IS NULL) AS "commentCount",
    (SELECT value FROM post_votes v WHERE v.post_id=p.id AND v.user_id=$2) AS "viewerVote",
    m.role AS "viewerMemberRole"
    FROM tech_hub_items t JOIN posts p ON p.id=t.post_id JOIN communities c ON c.id=p.community_id LEFT JOIN users u ON u.id=p.author_id
    LEFT JOIN community_memberships m ON m.community_id=p.community_id AND m.user_id=$2
    WHERE p.id=$1 AND p.deleted_at IS NULL AND (c.visibility='public' OR m.id IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM user_blocks b
      WHERE (b.blocker_id=$2 AND b.blocked_id=p.author_id) OR (b.blocked_id=$2 AND b.blocker_id=p.author_id))`,[id,user.id]);
  const row=found.rows[0];if(!row)return null;
  return {...row,viewerIsAuthor:row.authorId===user.id,canInteract:true,canEdit:Boolean(row.viewerMemberRole)&&row.authorId===user.id,canAdmin:isAdmin(user.role)};
}
export function techHubRoutes(app:FastifyInstance){
  app.get('/api/tech-hub',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;
    const parsed=z.object({category:category.optional(),format:format.optional(),sort:z.enum(['recent','trending','upcoming']).default('recent'),cursor:z.string().optional(),limit:z.coerce.number().int().min(1).max(30).default(20)}).safeParse(request.query);
    if(!parsed.success)return fail(reply,400,'INVALID_QUERY');const cursor=decode(parsed.data.cursor);if(cursor===false)return fail(reply,400,'INVALID_CURSOR');const {sort,limit}=parsed.data;
    const found=await pool.query(`WITH ranked AS (SELECT p.id,p.created_at,t.event_at,
      ((SELECT coalesce(sum(v.value),0)::int FROM post_votes v WHERE v.post_id=p.id)+(SELECT count(*)::int FROM post_comments pc WHERE pc.post_id=p.id AND pc.deleted_at IS NULL)*2) AS score
      FROM tech_hub_items t JOIN posts p ON p.id=t.post_id JOIN communities c ON c.id=p.community_id
      LEFT JOIN community_memberships m ON m.community_id=c.id AND m.user_id=$1
      WHERE p.deleted_at IS NULL AND (c.visibility='public' OR m.id IS NOT NULL)
      ${sort==='upcoming'?"AND t.format='event' AND t.event_at>=now()":''}
      AND ($2::text IS NULL OR t.category=$2) AND ($3::text IS NULL OR t.format=$3)
      AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=p.author_id) OR (b.blocked_id=$1 AND b.blocker_id=p.author_id))
    ), anchor AS (SELECT id,created_at,score,event_at FROM ranked WHERE id=$4::uuid)
    SELECT r.id FROM ranked r LEFT JOIN anchor a ON true WHERE $4::uuid IS NULL OR
      ${sort==='upcoming'?'(r.event_at,r.id)>(a.event_at,a.id)':sort==='trending'?'(r.score,r.created_at,r.id)<(a.score,a.created_at,a.id)':'(r.created_at,r.id)<(a.created_at,a.id)'}
    ORDER BY ${sort==='upcoming'?'r.event_at,r.id':(sort==='trending'?'r.score DESC,':'')+'r.created_at DESC,r.id DESC'} LIMIT $5`,[user.id,parsed.data.category??null,parsed.data.format??null,cursor,limit+1]);
    const page=found.rows.slice(0,limit);const items=await Promise.all(page.map(row=>detail(row.id,user)));
    return {items:items.filter(Boolean),nextCursor:found.rows.length>limit?encode(page.at(-1).id):null};
  });
  app.post('/api/tech-hub',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const parsed=techItemInput.safeParse(request.body);if(!parsed.success)return fail(reply,400,'INVALID_TECH_ITEM');
    const group=await community(user.id);if(!group||(!group.role&&!isAdmin(user.role)))return fail(reply,403,'MEMBERSHIP_REQUIRED');
    if(['event','announcement'].includes(parsed.data.format)&&!isAdmin(user.role))return fail(reply,403,'ADMIN_REQUIRED');
    const value=parsed.data;const client=await pool.connect();try{await client.query('BEGIN');
      if(!isAdmin(user.role)){
        const member=await client.query('SELECT 1 FROM community_memberships WHERE community_id=$1 AND user_id=$2 FOR SHARE',[group.id,user.id]);
        if(!member.rowCount){await client.query('ROLLBACK');return fail(reply,403,'MEMBERSHIP_REQUIRED');}
      }
      const id=await insertTechItem(client,group.id,user.id,value);
      await client.query('COMMIT');
      if(value.format==='announcement'||value.format==='event'){const members=await pool.query('SELECT user_id FROM community_memberships WHERE community_id=$1 AND user_id<>$2',[group.id,user.id]);
        for(const member of members.rows)await notify(member.user_id,user.id,'community_announcement',id,value.format==='event'?'A new Tech Hub event was posted.':'A new Tech Hub announcement was posted.','/tech-club');}
      return reply.code(201).send(await detail(id,user));
    }catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}
  });
  app.get('/api/tech-hub/:id',async(request,reply)=>{const user=await actor(app,request,reply);if(!user)return reply;const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return fail(reply,400,'INVALID_ID');return await detail(id,user)??fail(reply,404,'TECH_ITEM_NOT_FOUND');});
  app.patch('/api/tech-hub/:id',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return fail(reply,400,'INVALID_ID');
    const existing=await detail(id,user);if(!existing)return fail(reply,404,'TECH_ITEM_NOT_FOUND');if(!existing.canEdit&&!existing.canAdmin)return fail(reply,403,'OWNER_REQUIRED');
    const parsed=techItemInput.safeParse(request.body);if(!parsed.success)return fail(reply,400,'INVALID_TECH_ITEM');if(['event','announcement'].includes(parsed.data.format)&&!existing.canAdmin)return fail(reply,403,'ADMIN_REQUIRED');
    const value=parsed.data;const client=await pool.connect();try{await client.query('BEGIN');
      if(!existing.canAdmin){
        const member=await client.query('SELECT 1 FROM community_memberships m JOIN posts p ON p.community_id=m.community_id WHERE p.id=$1 AND m.user_id=$2 FOR SHARE OF m',[id,user.id]);
        if(!member.rowCount){await client.query('ROLLBACK');return fail(reply,403,'MEMBERSHIP_REQUIRED');}
      }
      const changedPost=await client.query('UPDATE posts SET body=$2,updated_at=now() WHERE id=$1 AND body IS DISTINCT FROM $2',[id,value.body]);
      const changedItem=await client.query(`UPDATE tech_hub_items SET category=$2,format=$3,github_url=$4,event_at=$5,team_size=$6 WHERE post_id=$1
        AND (category,format,github_url,event_at,team_size) IS DISTINCT FROM ($2,$3,$4,$5,$6)`,
      [id,value.category,value.format,value.githubUrl??null,value.eventAt??null,value.teamSize??null]);
      if(changedPost.rowCount||changedItem.rowCount)await client.query('DELETE FROM technical_reputation_approvals WHERE post_id=$1',[id]);
      await client.query('COMMIT');return detail(id,user);
    }catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}
  });
  app.delete('/api/tech-hub/:id',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return fail(reply,400,'INVALID_ID');
    const existing=await detail(id,user);if(!existing)return fail(reply,404,'TECH_ITEM_NOT_FOUND');if(!existing.viewerIsAuthor&&!existing.canAdmin)return fail(reply,403,'OWNER_REQUIRED');
    await pool.query('UPDATE posts SET deleted_at=now() WHERE id=$1',[id]);if(!existing.viewerIsAuthor&&existing.authorId)await notify(existing.authorId,user.id,'moderation',id,'Your Tech Hub post was removed by a moderator.','/tech-club');return {ok:true};
  });
}
