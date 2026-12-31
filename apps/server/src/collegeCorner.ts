import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { pool } from './db/clients.js';
import { session } from './auth.js';
import { notify } from './notifications.js';

const uuid=z.string().uuid();
const kind=z.enum(['notice','lost_found','question','campus_problem','suggestion','event','general_discussion','complaint']);
const status=z.enum(['open','under_review','response_received','resolved']);
const officialRoles=new Set(['college_rep','admin','super_admin']);
const moderationRoles=new Set(['moderator','college_rep','admin','super_admin']);
async function owner(id:string){const found=await pool.query('SELECT coalesce(p.author_id,a.user_id) AS id FROM posts p LEFT JOIN anonymous_post_authors a ON a.post_id=p.id WHERE p.id=$1',[id]);return found.rows[0]?.id as string|undefined;}
function fail(reply:FastifyReply,http:number,code:string){return reply.code(http).send({error:{code,message:code.replaceAll('_',' ')}});}
async function actor(app:FastifyInstance,request:FastifyRequest,reply:FastifyReply){const account=await session(app,request);if(!account){fail(reply,401,'UNAUTHORIZED');return null;}const role=await pool.query('SELECT role FROM users WHERE id=$1',[account.id]);return {id:account.id,role:String(role.rows[0]?.role??'student')};}
function decode(raw:unknown){if(raw===undefined)return null;if(typeof raw!=='string')return false;try{return uuid.parse(Buffer.from(raw,'base64url').toString());}catch{return false;}}
function encode(id:string){return Buffer.from(id).toString('base64url');}
async function detail(id:string,viewer:{id:string;role:string}){
  const found=await pool.query(`SELECT p.id,p.body,p.anonymous,p.created_at AS "createdAt",ci.type,ci.status,ci.status_updated_at AS "statusUpdatedAt",
    CASE WHEN p.anonymous THEN NULL ELSE p.author_id END AS "authorId",
    CASE WHEN p.anonymous OR u.privacy_profile='private' THEN NULL ELSE u.visible_name END AS "authorName",
    CASE WHEN p.anonymous OR u.privacy_profile='private' THEN NULL ELSE guild_primary_flair(u.id,u.flair) END AS "authorFlair",
    (coalesce(p.author_id=$2,false) OR EXISTS(SELECT 1 FROM anonymous_post_authors a WHERE a.post_id=p.id AND a.user_id=$2)) AS "viewerIsAuthor",
    (SELECT coalesce(sum(v.value),0)::int FROM post_votes v WHERE v.post_id=p.id) AS score,
    (SELECT count(*)::int FROM post_comments pc WHERE pc.post_id=p.id AND pc.deleted_at IS NULL) AS "commentCount",
    (SELECT value FROM post_votes v WHERE v.post_id=p.id AND v.user_id=$2) AS "viewerVote"
    FROM corner_items ci JOIN posts p ON p.id=ci.post_id LEFT JOIN users u ON u.id=p.author_id
    LEFT JOIN anonymous_post_authors apa ON apa.post_id=p.id
    WHERE p.id=$1 AND p.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM user_blocks b
      WHERE (b.blocker_id=$2 AND b.blocked_id=coalesce(p.author_id,apa.user_id)) OR (b.blocked_id=$2 AND b.blocker_id=coalesce(p.author_id,apa.user_id)))`,[id,viewer.id]);
  if(!found.rowCount)return null;
  const responses=await pool.query(`SELECT r.id,r.body,r.created_at AS "createdAt",r.updated_at AS "updatedAt",'official' AS designation,
    CASE WHEN u.privacy_profile='private' THEN NULL ELSE u.visible_name END AS "authorName"
    FROM corner_official_responses r JOIN users u ON u.id=r.author_id WHERE r.post_id=$1 AND r.deleted_at IS NULL ORDER BY r.created_at,r.id`,[id]);
  const assets=await pool.query('SELECT a.id,a.filename,a.mime_type AS "mimeType",a.byte_size AS "byteSize" FROM post_attachments pa JOIN media_assets a ON a.id=pa.asset_id WHERE pa.post_id=$1 ORDER BY a.created_at,a.id',[id]);
  return {...found.rows[0],attachments:assets.rows,officialResponses:responses.rows,canManage:officialRoles.has(viewer.role),canModerate:moderationRoles.has(viewer.role)};
}
export function collegeCornerRoutes(app:FastifyInstance){
  app.post('/api/college-corner',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;
    const parsed=z.object({body:z.string().trim().min(1).max(10000),type:kind,anonymous:z.boolean().default(false),attachmentIds:z.array(uuid).max(4).default([])}).strict().safeParse(request.body);
    if(!parsed.success)return fail(reply,400,'INVALID_CORNER_ITEM');
    const client=await pool.connect();try{await client.query('BEGIN');const created=await client.query("INSERT INTO posts(author_id,kind,body,anonymous) VALUES($1,'question',$2,$3) RETURNING id",[parsed.data.anonymous?null:user.id,parsed.data.body,parsed.data.anonymous]);const id=created.rows[0].id as string;
      if(parsed.data.anonymous)await client.query('INSERT INTO anonymous_post_authors(post_id,user_id) VALUES($1,$2)',[id,user.id]);
      for(const assetId of parsed.data.attachmentIds){const linked=await client.query(`INSERT INTO post_attachments(post_id,asset_id)
        SELECT $1,a.id FROM media_assets a WHERE a.id=$2 AND a.owner_id=$3 AND NOT EXISTS(SELECT 1 FROM post_attachments pa WHERE pa.asset_id=a.id) AND NOT EXISTS(SELECT 1 FROM messages msg WHERE msg.asset_id=a.id) RETURNING asset_id`,[id,assetId,user.id]);
        if(!linked.rowCount){await client.query('ROLLBACK');return fail(reply,400,'INVALID_ATTACHMENT');}}
      await client.query('INSERT INTO corner_items(post_id,type) VALUES($1,$2)',[id,parsed.data.type]);await client.query('COMMIT');return reply.code(201).send(await detail(id,user));
    }catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}
  });
  app.get('/api/college-corner',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;
    const parsed=z.object({type:kind.optional(),status:status.optional(),sort:z.enum(['recent','trending','supported']).default('recent'),q:z.string().trim().max(100).optional(),cursor:z.string().optional(),limit:z.coerce.number().int().min(1).max(30).default(20)}).safeParse(request.query);
    if(!parsed.success)return fail(reply,400,'INVALID_QUERY');const cursor=decode(parsed.data.cursor);if(cursor===false)return fail(reply,400,'INVALID_CURSOR');
    const {sort,limit}=parsed.data;
    const found=await pool.query(`WITH ranked AS (SELECT p.id,p.created_at,
      (SELECT coalesce(sum(v.value),0)::int FROM post_votes v WHERE v.post_id=p.id) AS score
      FROM corner_items ci JOIN posts p ON p.id=ci.post_id LEFT JOIN anonymous_post_authors apa ON apa.post_id=p.id
      WHERE p.deleted_at IS NULL AND ($2::text IS NULL OR ci.type=$2) AND ($3::text IS NULL OR ci.status=$3) AND ($6::text IS NULL OR to_tsvector('simple',p.body) @@ plainto_tsquery('simple',$6))
      AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=coalesce(p.author_id,apa.user_id)) OR (b.blocked_id=$1 AND b.blocker_id=coalesce(p.author_id,apa.user_id)))
    ), anchor AS (SELECT id,created_at,score FROM ranked WHERE id=$4::uuid)
    SELECT r.id FROM ranked r LEFT JOIN anchor a ON true WHERE $4::uuid IS NULL OR
      ${sort!=='recent'?'(r.score,r.created_at,r.id)<(a.score,a.created_at,a.id)':'(r.created_at,r.id)<(a.created_at,a.id)'}
    ORDER BY ${sort!=='recent'?'r.score DESC,':''}r.created_at DESC,r.id DESC LIMIT $5`,[user.id,parsed.data.type??null,parsed.data.status??null,cursor,limit+1,parsed.data.q||null]);
    const page=found.rows.slice(0,limit);const items=await Promise.all(page.map(row=>detail(row.id,user)));
    return {items:items.filter(Boolean),nextCursor:found.rows.length>limit?encode(page.at(-1).id):null};
  });
  app.get('/api/college-corner/:id',async(request,reply)=>{const user=await actor(app,request,reply);if(!user)return reply;const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return fail(reply,400,'INVALID_ID');return await detail(id,user)??fail(reply,404,'CORNER_ITEM_NOT_FOUND');});
  app.patch('/api/college-corner/:id/status',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;if(!officialRoles.has(user.role))return fail(reply,403,'ROLE_REQUIRED');
    const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return fail(reply,400,'INVALID_ID');const parsed=z.object({status}).strict().safeParse(request.body);if(!parsed.success)return fail(reply,400,'INVALID_STATUS');
    const updated=await pool.query('UPDATE corner_items SET status=$2,status_updated_at=now() WHERE post_id=$1 AND EXISTS(SELECT 1 FROM posts WHERE id=$1 AND deleted_at IS NULL) RETURNING post_id',[id,parsed.data.status]);
    if(!updated.rowCount)return fail(reply,404,'CORNER_ITEM_NOT_FOUND');const target=await owner(id);if(target)await notify(target,user.id,'moderation',`${id}:${parsed.data.status}`,'A concern you raised changed status.','/college-corner');return detail(id,user);
  });
  app.post('/api/college-corner/:id/responses',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;if(!officialRoles.has(user.role))return fail(reply,403,'ROLE_REQUIRED');
    const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return fail(reply,400,'INVALID_ID');const parsed=z.object({body:z.string().trim().min(1).max(4000)}).strict().safeParse(request.body);if(!parsed.success)return fail(reply,400,'INVALID_RESPONSE');
    const client=await pool.connect();try{await client.query('BEGIN');const item=await client.query('SELECT 1 FROM corner_items ci JOIN posts p ON p.id=ci.post_id WHERE ci.post_id=$1 AND p.deleted_at IS NULL FOR UPDATE',[id]);if(!item.rowCount){await client.query('ROLLBACK');return fail(reply,404,'CORNER_ITEM_NOT_FOUND');}
      const created=await client.query('INSERT INTO corner_official_responses(post_id,author_id,body) VALUES($1,$2,$3) RETURNING id',[id,user.id,parsed.data.body]);
      await client.query("UPDATE corner_items SET status='response_received',status_updated_at=now() WHERE post_id=$1 AND status<>'resolved'",[id]);await client.query('COMMIT');const target=await owner(id);if(target)await notify(target,user.id,'moderation',created.rows[0].id,'A college representative responded to your concern.','/college-corner');return reply.code(201).send(await detail(id,user));
    }catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}
  });
  app.delete('/api/college-corner/:id',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return fail(reply,400,'INVALID_ID');
    const item=await detail(id,user);if(!item)return fail(reply,404,'CORNER_ITEM_NOT_FOUND');if(!item.viewerIsAuthor&&!moderationRoles.has(user.role))return fail(reply,403,'OWNER_REQUIRED');
    await pool.query('UPDATE posts SET deleted_at=now() WHERE id=$1',[id]);if(!item.viewerIsAuthor){const target=await owner(id);if(target)await notify(target,user.id,'moderation',id,'Your concern was removed by a moderator.','/college-corner');}return {ok:true};
  });
}
