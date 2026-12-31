import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Server } from 'socket.io';
import { z } from 'zod';
import { pool } from './db/clients.js';
import { session } from './auth.js';

const uuid=z.string().uuid();
const types=['friend_request','friend_accepted','reply','mention','message','community_announcement','game_invite','moderation'] as const;
const notificationType=z.enum(types);
export type NotificationType=(typeof types)[number];
let socketServer:Server|undefined;
export function setNotificationIO(io:Server){socketServer=io;}
function fail(reply:FastifyReply,status:number,code:string){return reply.code(status).send({error:{code,message:code.replaceAll('_',' ')}});}
async function actor(app:FastifyInstance,request:FastifyRequest,reply:FastifyReply){const user=await session(app,request);if(!user){fail(reply,401,'UNAUTHORIZED');return null;}return user;}
function decode(raw:unknown){if(raw===undefined)return null;if(typeof raw!=='string')return false;try{return uuid.parse(Buffer.from(raw,'base64url').toString());}catch{return false;}}
function encode(id:string){return Buffer.from(id).toString('base64url');}
async function unreadCount(userId:string){const found=await pool.query(`SELECT count(*)::int AS count FROM notifications n WHERE n.user_id=$1 AND n.read_at IS NULL
  AND (n.actor_id IS NULL OR NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=n.actor_id) OR (b.blocked_id=$1 AND b.blocker_id=n.actor_id)))`,[userId]);return found.rows[0].count as number;}

export async function notify(recipientId:string,actorId:string,type:NotificationType,sourceId:string,body:string,link:string){
  if(recipientId===actorId)return;
  try{
    const inserted=await pool.query(`INSERT INTO notifications(user_id,actor_id,type,body,link,dedup_key)
      SELECT $1,$2,$3,$4,$5,$6 WHERE NOT EXISTS(SELECT 1 FROM notification_preferences p WHERE p.user_id=$1 AND p.type=$3 AND NOT p.enabled)
      AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=$2) OR (b.blocked_id=$1 AND b.blocker_id=$2))
      ON CONFLICT(dedup_key) DO NOTHING RETURNING id,type,body,link,created_at AS "createdAt",read_at AS "readAt"`,
      [recipientId,actorId,type,body,link,`${recipientId}:${type}:${sourceId}`]);
    if(inserted.rowCount){socketServer?.to(`user:${recipientId}`).emit('notification:new',inserted.rows[0]);socketServer?.to(`user:${recipientId}`).emit('notification:count',{unreadCount:await unreadCount(recipientId)});}
  }catch{console.error('Notification delivery failed');}
}

export async function notifyMentions(body:string,postId:string,actorId:string,sourceId:string,link:string,exclude:string[]=[]){
  const usernames=[...new Set([...body.matchAll(/@([A-Za-z0-9_]{3,40})\b/g)].map(match=>match[1]!.toLowerCase()))].slice(0,10);
  if(!usernames.length)return;
  const found=await pool.query(`SELECT u.id FROM users u WHERE lower(u.username)=ANY($1::text[]) AND u.id<>$2
    AND (u.email_verified_at IS NOT NULL OR u.access_approved_at IS NOT NULL)
    AND (u.privacy_profile='college' OR (u.privacy_profile='friends' AND EXISTS(SELECT 1 FROM friendships f WHERE f.user_low=least(u.id,$2::uuid) AND f.user_high=greatest(u.id,$2::uuid))))
    AND EXISTS(SELECT 1 FROM posts p LEFT JOIN communities c ON c.id=p.community_id WHERE p.id=$3 AND p.deleted_at IS NULL
      AND (p.community_id IS NULL OR c.visibility='public' OR EXISTS(SELECT 1 FROM community_memberships m WHERE m.community_id=p.community_id AND m.user_id=u.id)))`,[usernames,actorId,postId]);
  for(const row of found.rows)if(!exclude.includes(row.id))await notify(row.id,actorId,'mention',sourceId,'You were mentioned in a campus discussion.',link);
}

export function notificationRoutes(app:FastifyInstance){
  app.get('/api/notifications',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;
    const parsed=z.object({cursor:z.string().optional(),limit:z.coerce.number().int().min(1).max(50).default(20)}).safeParse(request.query);if(!parsed.success)return fail(reply,400,'INVALID_QUERY');
    const cursor=decode(parsed.data.cursor);if(cursor===false)return fail(reply,400,'INVALID_CURSOR');
    const found=await pool.query(`SELECT n.id,n.type,n.body,n.link,n.created_at AS "createdAt",n.read_at AS "readAt" FROM notifications n
      WHERE n.user_id=$1 AND ($2::uuid IS NULL OR (n.created_at,n.id)<(SELECT created_at,id FROM notifications WHERE id=$2::uuid AND user_id=$1))
      AND (n.actor_id IS NULL OR NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=n.actor_id) OR (b.blocked_id=$1 AND b.blocker_id=n.actor_id)))
      ORDER BY n.created_at DESC,n.id DESC LIMIT $3`,[user.id,cursor,parsed.data.limit+1]);
    const items=found.rows.slice(0,parsed.data.limit);return {items,nextCursor:found.rows.length>parsed.data.limit?encode(items.at(-1).id):null,unreadCount:await unreadCount(user.id)};
  });
  app.get('/api/notifications/unread-count',async(request,reply)=>{const user=await actor(app,request,reply);return user?{unreadCount:await unreadCount(user.id)}:reply;});
  app.post('/api/notifications/:id/read',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return fail(reply,400,'INVALID_ID');
    const updated=await pool.query('UPDATE notifications SET read_at=coalesce(read_at,now()) WHERE id=$1 AND user_id=$2 RETURNING id',[id,user.id]);if(!updated.rowCount)return fail(reply,404,'NOTIFICATION_NOT_FOUND');
    const count=await unreadCount(user.id);socketServer?.to(`user:${user.id}`).emit('notification:read',{id,readAt:new Date().toISOString(),unreadCount:count});socketServer?.to(`user:${user.id}`).emit('notification:count',{unreadCount:count});return {ok:true,unreadCount:count};
  });
  app.post('/api/notifications/read-all',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;await pool.query('UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL',[user.id]);
    const count=await unreadCount(user.id);
    socketServer?.to(`user:${user.id}`).emit('notification:read',{readAt:new Date().toISOString(),unreadCount:count});socketServer?.to(`user:${user.id}`).emit('notification:count',{unreadCount:count});return {ok:true,unreadCount:count};
  });
  app.get('/api/notifications/preferences',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const found=await pool.query('SELECT type,enabled FROM notification_preferences WHERE user_id=$1',[user.id]);
    const saved=new Map(found.rows.map(row=>[row.type,row.enabled]));return {items:types.map(type=>({type,enabled:saved.get(type)??true}))};
  });
  app.put('/api/notifications/preferences',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const parsed=z.object({type:notificationType,enabled:z.boolean()}).strict().safeParse(request.body);if(!parsed.success)return fail(reply,400,'INVALID_PREFERENCE');
    await pool.query('INSERT INTO notification_preferences(user_id,type,enabled) VALUES($1,$2,$3) ON CONFLICT(user_id,type) DO UPDATE SET enabled=EXCLUDED.enabled',[user.id,parsed.data.type,parsed.data.enabled]);return {ok:true};
  });
}
