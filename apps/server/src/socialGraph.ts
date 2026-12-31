import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { pool } from './db/clients.js';
import { session } from './auth.js';
import type { PoolClient } from 'pg';
import { notify } from './notifications.js';

const uuid=z.string().uuid();
function fail(reply:FastifyReply,status:number,code:string){return reply.code(status).send({error:{code,message:code.replaceAll('_',' ')}});}
async function actor(app:FastifyInstance,request:FastifyRequest,reply:FastifyReply){const user=await session(app,request);if(!user){fail(reply,401,'UNAUTHORIZED');return null;}return user;}
export async function blocked(first:string,second:string){const result=await pool.query('SELECT 1 FROM user_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)',[first,second]);return Boolean(result.rowCount);}
export async function friends(first:string,second:string){const result=await pool.query('SELECT 1 FROM friendships WHERE user_low=least($1::uuid,$2::uuid) AND user_high=greatest($1::uuid,$2::uuid)',[first,second]);return Boolean(result.rowCount);}
async function targetExists(id:string){const found=await pool.query('SELECT 1 FROM users WHERE id=$1 AND (email_verified_at IS NOT NULL OR access_approved_at IS NOT NULL)',[id]);return Boolean(found.rowCount);}
function pair(first:string,second:string){return first<second?[first,second]:[second,first];}
async function lockPair(client:PoolClient,first:string,second:string){const [low,high]=pair(first,second);await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text||':'||$2::text,0))",[low,high]);}

export function socialGraphRoutes(app:FastifyInstance){
  app.get('/api/friends',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;
    const found=await pool.query(`SELECT u.id,CASE WHEN u.privacy_profile='private' THEN NULL ELSE u.visible_name END AS "visibleName",u.avatar_url AS "avatarUrl",f.created_at AS "friendsSince"
      FROM friendships f JOIN users u ON u.id=CASE WHEN f.user_low=$1 THEN f.user_high ELSE f.user_low END
      WHERE f.user_low=$1 OR f.user_high=$1 ORDER BY u.visible_name,u.id`,[user.id]);return {items:found.rows};
  });

  app.get('/api/friends/profile/:userId',async(request,reply)=>{
    const viewer=await actor(app,request,reply);if(!viewer)return reply;
    const target=(request.params as {userId:string}).userId;
    if(!uuid.safeParse(target).success)return fail(reply,400,'INVALID_USER');
    if(target!==viewer.id&&await blocked(viewer.id,target))return fail(reply,403,'USER_UNAVAILABLE');
    const profile=await pool.query("SELECT privacy_profile FROM users WHERE id=$1 AND (email_verified_at IS NOT NULL OR access_approved_at IS NOT NULL)",[target]);
    if(!profile.rowCount)return fail(reply,404,'USER_NOT_FOUND');
    if(target!==viewer.id&&(profile.rows[0].privacy_profile==='private'||profile.rows[0].privacy_profile==='friends'&&!await friends(viewer.id,target)))return fail(reply,403,'PROFILE_PRIVATE');
    const count=await pool.query('SELECT count(*)::int AS count FROM friendships WHERE user_low=$1 OR user_high=$1',[target]);
    const found=await pool.query(`SELECT u.id,u.visible_name AS "visibleName",u.avatar_url AS "avatarUrl",f.created_at AS "friendsSince"
      FROM friendships f JOIN users u ON u.id=CASE WHEN f.user_low=$1 THEN f.user_high ELSE f.user_low END
      WHERE (f.user_low=$1 OR f.user_high=$1) AND (u.email_verified_at IS NOT NULL OR u.access_approved_at IS NOT NULL)
        AND (u.id=$2 OR u.privacy_profile='college' OR (u.privacy_profile='friends' AND EXISTS(SELECT 1 FROM friendships vf WHERE vf.user_low=least(u.id,$2::uuid) AND vf.user_high=greatest(u.id,$2::uuid))))
        AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=u.id) OR (b.blocker_id=u.id AND b.blocked_id=$2))
      ORDER BY lower(u.visible_name),u.id LIMIT 100`,[target,viewer.id]);
    return {count:count.rows[0].count,items:found.rows};
  });

  app.get('/api/friends/requests',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;
    const found=await pool.query(`SELECT r.id,r.sender_id AS "senderId",r.receiver_id AS "receiverId",r.created_at AS "createdAt",
      CASE WHEN u.privacy_profile='private' THEN NULL ELSE u.visible_name END AS "otherName",u.id AS "otherId"
      FROM friend_requests r JOIN users u ON u.id=CASE WHEN r.sender_id=$1 THEN r.receiver_id ELSE r.sender_id END
      WHERE (r.sender_id=$1 OR r.receiver_id=$1) AND r.status='pending' ORDER BY r.created_at DESC`,[user.id]);
    return {incoming:found.rows.filter(row=>row.receiverId===user.id),outgoing:found.rows.filter(row=>row.senderId===user.id)};
  });

  app.get('/api/friends/status/:userId',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;
    const id=(request.params as {userId:string}).userId;if(!uuid.safeParse(id).success)return fail(reply,400,'INVALID_USER');if(id===user.id)return {status:'self',mutualCount:0};
    if(!await targetExists(id))return fail(reply,404,'USER_NOT_FOUND');
    const block=await pool.query('SELECT blocker_id FROM user_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)',[user.id,id]);
    if(block.rowCount)return {status:block.rows[0].blocker_id===user.id?'blocked':'unavailable',mutualCount:0};
    const friendship=await friends(user.id,id);
    const pending=await pool.query("SELECT id,sender_id FROM friend_requests WHERE ((sender_id=$1 AND receiver_id=$2) OR (sender_id=$2 AND receiver_id=$1)) AND status='pending'",[user.id,id]);
    const mutual=await pool.query(`SELECT count(*)::int AS count FROM friendships a JOIN friendships b
      ON CASE WHEN a.user_low=$1 THEN a.user_high ELSE a.user_low END=CASE WHEN b.user_low=$2 THEN b.user_high ELSE b.user_low END
      WHERE (a.user_low=$1 OR a.user_high=$1) AND (b.user_low=$2 OR b.user_high=$2)
        AND NOT EXISTS(SELECT 1 FROM user_blocks x WHERE (x.blocker_id=$1 AND x.blocked_id=CASE WHEN a.user_low=$1 THEN a.user_high ELSE a.user_low END)
          OR (x.blocked_id=$1 AND x.blocker_id=CASE WHEN a.user_low=$1 THEN a.user_high ELSE a.user_low END))`,[user.id,id]);
    return {status:friendship?'friends':pending.rowCount?(pending.rows[0].sender_id===user.id?'outgoing':'incoming'):'none',requestId:pending.rows[0]?.id??null,mutualCount:mutual.rows[0].count};
  });

  app.get('/api/friends/mutual/:userId',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;
    const id=(request.params as {userId:string}).userId;if(!uuid.safeParse(id).success)return fail(reply,400,'INVALID_USER');if(!await targetExists(id))return fail(reply,404,'USER_NOT_FOUND');if(await blocked(user.id,id))return fail(reply,403,'USER_UNAVAILABLE');
    const found=await pool.query(`SELECT u.id,CASE WHEN u.privacy_profile='private' THEN NULL ELSE u.visible_name END AS "visibleName"
      FROM friendships a JOIN friendships b ON CASE WHEN a.user_low=$1 THEN a.user_high ELSE a.user_low END=CASE WHEN b.user_low=$2 THEN b.user_high ELSE b.user_low END
      JOIN users u ON u.id=CASE WHEN a.user_low=$1 THEN a.user_high ELSE a.user_low END
      WHERE (a.user_low=$1 OR a.user_high=$1) AND (b.user_low=$2 OR b.user_high=$2)
      AND NOT EXISTS(SELECT 1 FROM user_blocks x WHERE (x.blocker_id=$1 AND x.blocked_id=u.id) OR (x.blocker_id=u.id AND x.blocked_id=$1))
      ORDER BY u.visible_name,u.id LIMIT 20`,[user.id,id]);return {items:found.rows};
  });

  app.post('/api/friends/requests',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;
    const parsed=z.object({userId:uuid}).strict().safeParse(request.body);if(!parsed.success)return fail(reply,400,'INVALID_USER');const target=parsed.data.userId;
    if(target===user.id)return fail(reply,400,'SELF_REQUEST');if(!await targetExists(target))return fail(reply,404,'USER_NOT_FOUND');
    const client=await pool.connect();try{await client.query('BEGIN');await lockPair(client,user.id,target);
      const block=await client.query('SELECT 1 FROM user_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)',[user.id,target]);if(block.rowCount){await client.query('ROLLBACK');return fail(reply,403,'USER_UNAVAILABLE');}
      const [low,high]=pair(user.id,target);const existing=await client.query('SELECT 1 FROM friendships WHERE user_low=$1 AND user_high=$2',[low,high]);if(existing.rowCount){await client.query('ROLLBACK');return fail(reply,409,'ALREADY_FRIENDS');}
      const recent=await client.query("SELECT count(*)::int AS count FROM friend_requests WHERE sender_id=$1 AND created_at>now()-interval '1 day'",[user.id]);if(recent.rows[0].count>=50){await client.query('ROLLBACK');return fail(reply,429,'REQUEST_LIMIT');}
      const inserted=await client.query('INSERT INTO friend_requests(sender_id,receiver_id) VALUES($1,$2) RETURNING id',[user.id,target]);await client.query('COMMIT');await notify(target,user.id,'friend_request',inserted.rows[0].id,'You have a new friend request.','/profile/'+user.id);return reply.code(201).send({id:inserted.rows[0].id});
    }catch(cause:any){await client.query('ROLLBACK');if(cause?.code==='23505')return fail(reply,409,'REQUEST_EXISTS');throw cause;}finally{client.release();}
  });

  app.post('/api/friends/requests/:id/accept',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return fail(reply,400,'INVALID_ID');
    const original=await pool.query("SELECT sender_id,receiver_id FROM friend_requests WHERE id=$1 AND status='pending'",[id]);if(!original.rowCount||original.rows[0].receiver_id!==user.id)return fail(reply,403,'REQUEST_UNAVAILABLE');
    const client=await pool.connect();try{await client.query('BEGIN');await lockPair(client,user.id,original.rows[0].sender_id);const found=await client.query("SELECT sender_id,receiver_id FROM friend_requests WHERE id=$1 AND status='pending' FOR UPDATE",[id]);
      if(!found.rowCount||found.rows[0].receiver_id!==user.id){await client.query('ROLLBACK');return fail(reply,403,'REQUEST_UNAVAILABLE');}
      const sender=found.rows[0].sender_id as string;
      const block=await client.query('SELECT 1 FROM user_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)',[user.id,sender]);if(block.rowCount){await client.query('ROLLBACK');return fail(reply,403,'USER_UNAVAILABLE');}
      const [low,high]=pair(user.id,sender);await client.query('INSERT INTO friendships(user_low,user_high) VALUES($1,$2) ON CONFLICT DO NOTHING',[low,high]);
      await client.query("UPDATE friend_requests SET status='accepted',decided_at=now() WHERE id=$1",[id]);await client.query('COMMIT');await notify(sender,user.id,'friend_accepted',id,'A friend request was accepted.','/profile/'+user.id);return {ok:true};
    }catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}
  });

  for(const decision of ['reject','cancel'] as const)app.post(`/api/friends/requests/:id/${decision}`,async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return fail(reply,400,'INVALID_ID');
    const column=decision==='reject'?'receiver_id':'sender_id';
    const updated=await pool.query(`UPDATE friend_requests SET status=$3,decided_at=now() WHERE id=$1 AND ${column}=$2 AND status='pending' RETURNING id`,[id,user.id,decision==='reject'?'rejected':'canceled']);
    if(!updated.rowCount)return fail(reply,403,'REQUEST_UNAVAILABLE');return {ok:true};
  });

  app.delete('/api/friends/:userId',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const id=(request.params as {userId:string}).userId;if(!uuid.safeParse(id).success)return fail(reply,400,'INVALID_USER');
    const [low,high]=pair(user.id,id);const removed=await pool.query('DELETE FROM friendships WHERE user_low=$1 AND user_high=$2 RETURNING user_low',[low,high]);if(!removed.rowCount)return fail(reply,404,'FRIENDSHIP_NOT_FOUND');return {ok:true};
  });

  app.get('/api/blocks',async(request,reply)=>{const user=await actor(app,request,reply);if(!user)return reply;const found=await pool.query('SELECT blocked_id AS "userId",created_at AS "createdAt" FROM user_blocks WHERE blocker_id=$1 ORDER BY created_at DESC',[user.id]);return {items:found.rows};});
  app.post('/api/blocks',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const parsed=z.object({userId:uuid}).strict().safeParse(request.body);if(!parsed.success)return fail(reply,400,'INVALID_USER');const target=parsed.data.userId;
    if(target===user.id)return fail(reply,400,'SELF_BLOCK');if(!await targetExists(target))return fail(reply,404,'USER_NOT_FOUND');
    const client=await pool.connect();try{await client.query('BEGIN');await lockPair(client,user.id,target);await client.query('INSERT INTO user_blocks(blocker_id,blocked_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[user.id,target]);
      const [low,high]=pair(user.id,target);await client.query('DELETE FROM friendships WHERE user_low=$1 AND user_high=$2',[low,high]);
      await client.query("UPDATE friend_requests SET status='canceled',decided_at=now() WHERE status='pending' AND ((sender_id=$1 AND receiver_id=$2) OR (sender_id=$2 AND receiver_id=$1))",[user.id,target]);
      await client.query('COMMIT');return {ok:true};}catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}
  });
  app.delete('/api/blocks/:userId',async(request,reply)=>{const user=await actor(app,request,reply);if(!user)return reply;const id=(request.params as {userId:string}).userId;if(!uuid.safeParse(id).success)return fail(reply,400,'INVALID_USER');await pool.query('DELETE FROM user_blocks WHERE blocker_id=$1 AND blocked_id=$2',[user.id,id]);return {ok:true};});
  app.post('/api/users/:userId/report',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const id=(request.params as {userId:string}).userId;if(!uuid.safeParse(id).success)return fail(reply,400,'INVALID_USER');if(id===user.id)return fail(reply,400,'SELF_REPORT');if(!await targetExists(id))return fail(reply,404,'USER_NOT_FOUND');
    const parsed=z.object({reason:z.string().trim().min(3).max(500)}).strict().safeParse(request.body);if(!parsed.success)return fail(reply,400,'INVALID_REPORT');
    await pool.query('INSERT INTO user_reports(reporter_id,reported_id,reason) VALUES($1,$2,$3) ON CONFLICT(reporter_id,reported_id) DO UPDATE SET reason=EXCLUDED.reason,created_at=now()',[user.id,id,parsed.data.reason]);return reply.code(202).send({ok:true});
  });
}
