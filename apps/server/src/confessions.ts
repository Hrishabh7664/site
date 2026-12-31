import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { pool } from './db/clients.js';
import { session } from './auth.js';

const uuid=z.string().uuid();
const category=z.enum(['campus','relationships','academics','gratitude','other']);
const rank=z.enum(['daily','weekly','all','trending']);
function fail(reply:FastifyReply,status:number,code:string){return reply.code(status).send({error:{code,message:code.replaceAll('_',' ')}});}
async function actor(app:FastifyInstance,request:FastifyRequest,reply:FastifyReply){const user=await session(app,request);if(!user){fail(reply,401,'UNAUTHORIZED');return null;}return user;}
function cursorDecode(raw:unknown){if(raw===undefined)return null;if(typeof raw!=='string')return false;try{return uuid.parse(Buffer.from(raw,'base64url').toString());}catch{return false;}}
function cursorEncode(id:string){return Buffer.from(id).toString('base64url');}

const summarySql=`SELECT p.id,p.body,p.created_at AS "createdAt",cf.category,
  (SELECT coalesce(sum(v.value),0)::int FROM post_votes v WHERE v.post_id=p.id) AS score,
  (SELECT count(*)::int FROM post_comments pc WHERE pc.post_id=p.id AND pc.deleted_at IS NULL) AS "commentCount",
  (SELECT value FROM post_votes v WHERE v.post_id=p.id AND v.user_id=$2) AS "viewerVote",
  EXISTS(SELECT 1 FROM anonymous_post_authors a WHERE a.post_id=p.id AND a.user_id=$2) AS "viewerIsAuthor"
  FROM confessions cf JOIN posts p ON p.id=cf.post_id JOIN anonymous_post_authors author ON author.post_id=p.id
  WHERE p.id=$1 AND p.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM user_blocks b
    WHERE (b.blocker_id=$2 AND b.blocked_id=author.user_id) OR (b.blocked_id=$2 AND b.blocker_id=author.user_id))`;
async function detail(id:string,userId:string){return (await pool.query(summarySql,[id,userId])).rows[0]??null;}

export function confessionRoutes(app:FastifyInstance){
  app.post('/api/confessions',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;
    const parsed=z.object({body:z.string().trim().min(1).max(10000),category}).strict().safeParse(request.body);
    if(!parsed.success)return fail(reply,400,'INVALID_CONFESSION');
    const client=await pool.connect();try{await client.query('BEGIN');
      const post=await client.query("INSERT INTO posts(author_id,kind,body,anonymous) VALUES(NULL,'text',$1,true) RETURNING id",[parsed.data.body]);
      const id=post.rows[0].id as string;
      await client.query('INSERT INTO anonymous_post_authors(post_id,user_id) VALUES($1,$2)',[id,user.id]);
      await client.query('INSERT INTO confessions(post_id,category) VALUES($1,$2)',[id,parsed.data.category]);
      await client.query('COMMIT');return reply.code(201).send(await detail(id,user.id));
    }catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}
  });

  app.get('/api/confessions',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;
    const parsed=z.object({rank:rank.default('trending'),category:category.optional(),cursor:z.string().optional(),limit:z.coerce.number().int().min(1).max(30).default(20)}).safeParse(request.query);
    if(!parsed.success)return fail(reply,400,'INVALID_QUERY');const cursor=cursorDecode(parsed.data.cursor);if(cursor===false)return fail(reply,400,'INVALID_CURSOR');
    const {rank:ranking,limit}=parsed.data;
    const period=ranking==='daily'?"p.created_at>=date_trunc('day',now())":ranking==='weekly'?"p.created_at>=now()-interval '7 days'":ranking==='trending'?"p.created_at>=now()-interval '7 days'":'true';
    const score=`((SELECT coalesce(sum(v.value),0)::int FROM post_votes v WHERE v.post_id=p.id)+(SELECT count(*)::int FROM post_comments pc WHERE pc.post_id=p.id AND pc.deleted_at IS NULL)*2)`;
    const rankScore=ranking==='trending'?`(${score})::numeric/(2+extract(epoch from now()-p.created_at)/3600)`:`(${score})::numeric`;
    const found=await pool.query(`WITH ranked AS (
      SELECT p.id,p.created_at,${rankScore} AS rank_score FROM confessions cf JOIN posts p ON p.id=cf.post_id
      JOIN anonymous_post_authors author ON author.post_id=p.id
      WHERE p.deleted_at IS NULL AND ${period} AND ($2::text IS NULL OR cf.category=$2)
        AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=author.user_id) OR (b.blocked_id=$1 AND b.blocker_id=author.user_id))
    ), anchor AS (SELECT rank_score,created_at,id FROM ranked WHERE id=$3::uuid)
    SELECT r.id FROM ranked r LEFT JOIN anchor a ON true WHERE $3::uuid IS NULL OR
      (r.rank_score,r.created_at,r.id)<(a.rank_score,a.created_at,a.id)
    ORDER BY r.rank_score DESC,r.created_at DESC,r.id DESC LIMIT $4`,[user.id,parsed.data.category??null,cursor,limit+1]);
    const page=found.rows.slice(0,limit);const items=await Promise.all(page.map(row=>detail(row.id,user.id)));
    return {items:items.filter(Boolean),nextCursor:found.rows.length>limit?cursorEncode(page.at(-1).id):null};
  });

  app.get('/api/confessions/top',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;
    const found=await pool.query(`SELECT p.id,coalesce(daily.score,0)::int AS score FROM confessions cf JOIN posts p ON p.id=cf.post_id
      JOIN anonymous_post_authors author ON author.post_id=p.id
      CROSS JOIN LATERAL (
        SELECT sum(v.value) AS score FROM post_votes v JOIN users voter ON voter.id=v.user_id
        WHERE v.post_id=p.id AND v.credited_at>=date_trunc('day',now()) AND v.user_id<>author.user_id
        AND (voter.email_verified_at IS NOT NULL OR voter.access_approved_at IS NOT NULL)
        AND voter.banned_at IS NULL AND (voter.suspended_until IS NULL OR voter.suspended_until<=now())
        AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE
          (b.blocker_id=v.user_id AND b.blocked_id=author.user_id) OR (b.blocker_id=author.user_id AND b.blocked_id=v.user_id))
      ) daily
      WHERE p.deleted_at IS NULL AND p.created_at>=date_trunc('day',now())
      AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=author.user_id) OR (b.blocked_id=$1 AND b.blocker_id=author.user_id))
      ORDER BY score DESC,
        (SELECT count(*) FROM post_comments pc WHERE pc.post_id=p.id AND pc.deleted_at IS NULL) DESC,p.created_at DESC,p.id DESC LIMIT 1`,[user.id]);
    const row=found.rows[0];
    const item=row?await detail(row.id,user.id):null;
    return {item:item?{...item,score:row.score}:null};
  });

  app.get('/api/confessions/:id',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const id=(request.params as {id:string}).id;
    if(!uuid.safeParse(id).success)return fail(reply,400,'INVALID_ID');const item=await detail(id,user.id);
    return item??fail(reply,404,'CONFESSION_NOT_FOUND');
  });
}
