import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Server } from 'socket.io';
import { z } from 'zod';
import { pool, redis } from './db/clients.js';
import { session } from './auth.js';
import { blocked, friends } from './socialGraph.js';
import { getRoom } from './services/roomService.js';
import { notify } from './notifications.js';

const uuid=z.string().uuid();
const replyPreview=`(SELECT json_build_object('id',q.id,'body',left(q.body,140),'kind',q.kind) FROM messages q
  WHERE q.id=m.reply_to_id AND q.conversation_id=m.conversation_id AND q.deleted_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=q.sender_id) OR (b.blocked_id=$2 AND b.blocker_id=q.sender_id)))`;
const messageInput=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('text'),body:z.string().trim().min(1).max(4000),replyToId:uuid.optional()}).strict(),
  z.object({kind:z.literal('image'),assetId:uuid,body:z.string().trim().max(4000).optional(),replyToId:uuid.optional()}).strict(),
  z.object({kind:z.literal('attachment'),assetId:uuid,body:z.string().trim().max(4000).optional(),replyToId:uuid.optional()}).strict(),
  z.object({kind:z.literal('game_invite'),roomCode:z.string().trim().min(4).max(12),gameId:z.string().trim().min(1).max(80),body:z.string().trim().max(4000).optional()}).strict()
]);
export type MessageInput=z.infer<typeof messageInput>;
type Membership={id:string;kind:'direct'|'group';name:string|null;membershipManaged:boolean;role:'member'|'admin';otherId:string|null;requestStatus:'pending'|null;requestDirection:'incoming'|'outgoing'|null};
let socketServer:Server|undefined;
export function setMessagingIO(io:Server){socketServer=io;}
export async function removeConversationAccess(conversationId:string,userId:string){
  await redis.del(`typing:${conversationId}:${userId}`);
  socketServer?.in(`user:${userId}`).socketsLeave(`conversation:${conversationId}`);
  socketServer?.to(`user:${userId}`).emit('conversation:removed',{conversationId});
}
function fail(reply:FastifyReply,status:number,code:string){return reply.code(status).send({error:{code,message:code.replaceAll('_',' ')}});}
async function actor(app:FastifyInstance,request:FastifyRequest,reply:FastifyReply){const user=await session(app,request);if(!user){fail(reply,401,'UNAUTHORIZED');return null;}return user;}
export async function membership(conversationId:string,userId:string):Promise<Membership|null>{
  if(!uuid.safeParse(conversationId).success)return null;
  const found=await pool.query(`SELECT c.id,c.kind,c.name,cm.role,EXISTS(SELECT 1 FROM community_chats cc WHERE cc.conversation_id=c.id) AS "membershipManaged",
    CASE WHEN dc.user_low=$2 THEN dc.user_high WHEN dc.user_high=$2 THEN dc.user_low ELSE NULL END AS "otherId",
    CASE WHEN mr.status='pending' THEN mr.status END AS "requestStatus",
    CASE WHEN mr.status='pending' THEN CASE WHEN mr.sender_id=$2 THEN 'outgoing' ELSE 'incoming' END END AS "requestDirection"
    FROM conversations c JOIN conversation_members cm ON cm.conversation_id=c.id AND cm.user_id=$2
    LEFT JOIN direct_conversations dc ON dc.conversation_id=c.id LEFT JOIN message_requests mr ON mr.conversation_id=c.id
    WHERE c.id=$1 AND (mr.conversation_id IS NULL OR mr.status='accepted' OR (mr.status='pending' AND (mr.sender_id=$2 OR mr.first_message_at IS NOT NULL)))`,[conversationId,userId]);
  const row=found.rows[0] as Membership|undefined;if(!row)return null;
  if(row.kind==='direct'&&row.otherId&&await blocked(userId,row.otherId))return null;
  return row;
}
async function notifyGroupMember(conversationId:string,target:string,actorId:string){
  socketServer?.to(`user:${target}`).emit('conversation:added',{conversationId});
  await notify(target,actorId,'message',conversationId,'You were added to a group conversation.',`/personal/${conversationId}`);
}
async function recipients(conversationId:string,senderId:string){
  const found=await pool.query(`SELECT cm.user_id FROM conversation_members cm WHERE cm.conversation_id=$1
    AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=cm.user_id) OR (b.blocked_id=$2 AND b.blocker_id=cm.user_id))`,[conversationId,senderId]);
  return found.rows.map(row=>row.user_id as string);
}
async function messageDetail(id:string,viewerId:string){
  const found=await pool.query(`SELECT m.id,m.conversation_id AS "conversationId",m.sender_id AS "senderId",CASE WHEN u.privacy_profile='private' THEN NULL ELSE u.visible_name END AS "senderName",CASE WHEN u.privacy_profile='private' THEN NULL ELSE guild_primary_flair(u.id,u.flair) END AS "senderFlair",m.kind,m.body,m.asset_id AS "assetId",m.game_id AS "gameId",m.room_code AS "roomCode",m.created_at AS "createdAt",${replyPreview} AS "replyTo",
    (SELECT coalesce(json_agg(json_build_object('userId',cm.user_id,'readAt',cm.last_read_at)),'[]'::json) FROM conversation_members cm
      WHERE cm.conversation_id=m.conversation_id AND cm.user_id<>m.sender_id AND cm.last_read_at>=m.created_at
      AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=cm.user_id) OR (b.blocked_id=$2 AND b.blocker_id=cm.user_id))) AS "readBy"
    FROM messages m LEFT JOIN users u ON u.id=m.sender_id WHERE m.id=$1 AND m.deleted_at IS NULL`,[id,viewerId]);return found.rows[0];
}
export async function createMessage(conversationId:string,userId:string,raw:unknown){
  const member=await membership(conversationId,userId);if(!member||member.kind==='direct'&&!member.otherId)throw Error('CONVERSATION_FORBIDDEN');
  const parsed=messageInput.safeParse(raw);if(!parsed.success)throw Error('INVALID_MESSAGE');const input=parsed.data;
  if(input.kind==='game_invite'){const room=await getRoom(input.roomCode.toUpperCase());if(!room||room.gameId!==input.gameId||!room.players.some(player=>player.id===userId))throw Error('INVALID_GAME_INVITE');}
  const client=await pool.connect();let id:string;
  try{await client.query('BEGIN');
    if(member.kind==='direct'&&member.otherId){const [low,high]=userId<member.otherId?[userId,member.otherId]:[member.otherId,userId];await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text||':'||$2::text,0))",[low,high]);}
    const active=await client.query('SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND user_id=$2 FOR SHARE',[conversationId,userId]);if(!active.rowCount)throw Error('CONVERSATION_FORBIDDEN');
    if(member.kind==='direct'&&member.otherId){
      const block=await client.query('SELECT 1 FROM user_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)',[userId,member.otherId]);
      if(block.rowCount)throw Error('CONVERSATION_FORBIDDEN');
      const found=await client.query('SELECT status,sender_id,first_message_at FROM message_requests WHERE conversation_id=$1 FOR UPDATE',[conversationId]);
      const pending=found.rows[0];
      if(pending?.status==='declined')throw Error('CONVERSATION_FORBIDDEN');
      if(pending?.status==='pending'){
        if(pending.sender_id!==userId||pending.first_message_at||input.kind!=='text'||input.replyToId||input.body.length>1000)throw Error('MESSAGE_REQUEST_PENDING');
        const target=await client.query(`SELECT 1 FROM users WHERE id=$1 AND privacy_profile='college'
          AND (email_verified_at IS NOT NULL OR access_approved_at IS NOT NULL)
          AND banned_at IS NULL AND (suspended_until IS NULL OR suspended_until<=now())`,[member.otherId]);
        if(!target.rowCount)throw Error('CONVERSATION_FORBIDDEN');
        await client.query('UPDATE message_requests SET first_message_at=now() WHERE conversation_id=$1',[conversationId]);
      }
    }
    if('replyToId' in input&&input.replyToId){
      const parent=await client.query(`SELECT 1 FROM messages m WHERE m.id=$1 AND m.conversation_id=$2 AND m.deleted_at IS NULL
        AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$3 AND b.blocked_id=m.sender_id) OR (b.blocker_id=$3 AND b.blocked_id=m.sender_id))`,[input.replyToId,conversationId,userId]);
      if(!parent.rowCount)throw Error('INVALID_REPLY');
    }
    if(input.kind==='image'||input.kind==='attachment'){
      const asset=await client.query(`SELECT mime_type FROM media_assets a WHERE a.id=$1 AND a.owner_id=$2
        AND NOT EXISTS(SELECT 1 FROM post_attachments pa WHERE pa.asset_id=a.id)
        AND NOT EXISTS(SELECT 1 FROM messages m WHERE m.asset_id=a.id)
        AND NOT EXISTS(SELECT 1 FROM conversations c WHERE c.avatar_asset_id=a.id) FOR UPDATE`,[input.assetId,userId]);
      if(!asset.rowCount||input.kind==='image'&&!String(asset.rows[0].mime_type).startsWith('image/')){await client.query('ROLLBACK');throw Error('INVALID_ATTACHMENT');}
    }
    const inserted=await client.query(`INSERT INTO messages(conversation_id,sender_id,kind,body,asset_id,game_id,room_code,reply_to_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,[conversationId,userId,input.kind,'body' in input?input.body||null:null,'assetId' in input?input.assetId:null,'gameId' in input?input.gameId:null,'roomCode' in input?input.roomCode.toUpperCase():null,'replyToId' in input?input.replyToId??null:null]);
    id=inserted.rows[0].id;await client.query('COMMIT');
  }catch(cause){try{await client.query('ROLLBACK');}catch{}throw cause;}finally{client.release();}
  const message=await messageDetail(id!,userId);
  for(const target of await recipients(conversationId,userId)){
    socketServer?.to(`user:${target}`).emit('message:new',target===userId?message:await messageDetail(id!,target));
    if(target!==userId){const allowed=await pool.query('SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND user_id=$2 AND (muted_until IS NULL OR muted_until<now())',[conversationId,target]);
      if(allowed.rowCount)await notify(target,userId,input.kind==='game_invite'?'game_invite':'message',id!,input.kind==='game_invite'?'You received a game invitation.':member.requestStatus?'You have a new message request.':'You have a new message.',input.kind==='game_invite'?`/gaming?room=${encodeURIComponent(input.roomCode.toUpperCase())}`:`/personal/${conversationId}`);}
  }
  return message;
}
export async function emitTyping(conversationId:string,userId:string,active:boolean){
  const member=await membership(conversationId,userId);
  if(!member||member.requestStatus)return false;
  const key=`typing:${conversationId}:${userId}`;if(active)await redis.set(key,'1','EX',4);else await redis.del(key);
  for(const target of await recipients(conversationId,userId))if(target!==userId)socketServer?.to(`user:${target}`).emit('message:typing',{conversationId,userId,active});
  return true;
}
export async function emitMemberPresence(userId:string,online:boolean){
  const found=await pool.query(`SELECT m.conversation_id FROM conversation_members m WHERE m.user_id=$1
    AND NOT EXISTS(SELECT 1 FROM message_requests r WHERE r.conversation_id=m.conversation_id AND r.status<>'accepted')`,[userId]);
  for(const row of found.rows)for(const target of await recipients(row.conversation_id,userId))if(target!==userId)socketServer?.to(`user:${target}`).emit('message:presence',{conversationId:row.conversation_id,userId,online});
}
function cursorDecode(raw:unknown){if(raw===undefined)return null;if(typeof raw!=='string')return false;try{return uuid.parse(Buffer.from(raw,'base64url').toString());}catch{return false;}}
function cursorEncode(id:string){return Buffer.from(id).toString('base64url');}

export function messagingRoutes(app:FastifyInstance){
  app.get('/api/conversations',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;
    const inbox=z.object({inbox:z.enum(['main','requests']).default('main')}).safeParse(request.query);
    if(!inbox.success)return fail(reply,400,'INVALID_QUERY');
    const found=await pool.query(`SELECT c.id,c.kind,c.name,c.created_at AS "createdAt",cm.role,cm.muted_until AS "mutedUntil",c.avatar_asset_id AS "avatarAssetId",
      CASE WHEN dc.user_low=$1 THEN dc.user_high WHEN dc.user_high=$1 THEN dc.user_low ELSE NULL END AS "otherId",
      CASE WHEN mr.status='pending' THEN CASE WHEN mr.sender_id=$1 THEN 'outgoing' ELSE 'incoming' END END AS "requestDirection",
      (SELECT CASE WHEN u.privacy_profile='private' THEN NULL ELSE u.visible_name END FROM users u WHERE u.id=CASE WHEN dc.user_low=$1 THEN dc.user_high ELSE dc.user_low END) AS "otherName",
      (SELECT CASE WHEN u.privacy_profile='private' THEN NULL ELSE u.avatar_url END FROM users u WHERE u.id=CASE WHEN dc.user_low=$1 THEN dc.user_high ELSE dc.user_low END) AS "otherAvatarUrl",
      latest.activity_at AS "lastActivityAt",
      (SELECT count(*)::int FROM messages m WHERE m.conversation_id=c.id AND m.created_at>cm.last_read_at AND m.sender_id<>$1 AND m.deleted_at IS NULL
        AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=m.sender_id) OR (b.blocked_id=$1 AND b.blocker_id=m.sender_id))) AS "unreadCount",
      latest.preview AS "lastMessage"
      FROM conversation_members cm JOIN conversations c ON c.id=cm.conversation_id
      LEFT JOIN direct_conversations dc ON dc.conversation_id=c.id
      LEFT JOIN message_requests mr ON mr.conversation_id=c.id
      LEFT JOIN LATERAL (SELECT coalesce(m.body,CASE m.kind WHEN 'image' THEN 'Photo' WHEN 'attachment' THEN 'Attachment' ELSE 'Game invitation' END) AS preview,m.created_at AS activity_at
        FROM messages m WHERE m.conversation_id=c.id AND m.deleted_at IS NULL
        AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=m.sender_id) OR (b.blocked_id=$1 AND b.blocker_id=m.sender_id))
        ORDER BY m.created_at DESC,m.id DESC LIMIT 1) latest ON true
      WHERE cm.user_id=$1 AND (dc.conversation_id IS NULL OR NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=CASE WHEN dc.user_low=$1 THEN dc.user_high ELSE dc.user_low END)
        OR (b.blocked_id=$1 AND b.blocker_id=CASE WHEN dc.user_low=$1 THEN dc.user_high ELSE dc.user_low END)))
        AND CASE WHEN $2='requests' THEN mr.status='pending' AND mr.sender_id<>$1 AND mr.first_message_at IS NOT NULL
          ELSE mr.conversation_id IS NULL OR mr.status='accepted' OR (mr.status='pending' AND mr.sender_id=$1) END
      ORDER BY coalesce(latest.activity_at,c.created_at) DESC,c.id LIMIT 100`,[user.id,inbox.data.inbox]);return {items:found.rows};
  });

  app.post('/api/conversations/direct',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;
    const parsed=z.object({userId:uuid}).strict().safeParse(request.body);if(!parsed.success)return fail(reply,400,'INVALID_USER');const target=parsed.data.userId;
    if(target===user.id)return fail(reply,400,'SELF_CONVERSATION');
    const [low,high]=user.id<target?[user.id,target]:[target,user.id];const client=await pool.connect();try{await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text||':'||$2::text,0))",[low,high]);
      const blockedNow=await client.query('SELECT 1 FROM user_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)',[user.id,target]);
      if(blockedNow.rowCount){await client.query('ROLLBACK');return fail(reply,403,'USER_UNAVAILABLE');}
      const existing=await client.query(`SELECT dc.conversation_id,r.status,r.sender_id,r.first_message_at FROM direct_conversations dc
        LEFT JOIN message_requests r ON r.conversation_id=dc.conversation_id WHERE dc.user_low=$1 AND dc.user_high=$2`,[low,high]);
      const thread=existing.rows[0];
      if(thread){
        await client.query('COMMIT');
        if(thread.status==='declined'||(thread.status==='pending'&&thread.sender_id!==user.id&&!thread.first_message_at))return fail(reply,403,'USER_UNAVAILABLE');
        return {id:thread.conversation_id};
      }
      const eligible=await client.query(`SELECT privacy_profile,
        EXISTS(SELECT 1 FROM friendships WHERE user_low=$2 AND user_high=$3) AS friend
        FROM users WHERE id=$1 AND (email_verified_at IS NOT NULL OR access_approved_at IS NOT NULL)
        AND banned_at IS NULL AND (suspended_until IS NULL OR suspended_until<=now())`,[target,low,high]);
      const recipient=eligible.rows[0];
      if(!recipient||(!recipient.friend&&recipient.privacy_profile!=='college')){await client.query('ROLLBACK');return fail(reply,403,'USER_UNAVAILABLE');}
      if(!recipient.friend){
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended('message-requests:'||$1::text,0))",[user.id]);
        const sent=await client.query("SELECT count(*)::int AS count FROM message_requests WHERE sender_id=$1 AND created_at>now()-interval '1 day'",[user.id]);
        if(sent.rows[0].count>=10){await client.query('ROLLBACK');return fail(reply,429,'MESSAGE_REQUEST_LIMIT');}
      }
      const created=await client.query("INSERT INTO conversations(kind,created_by) VALUES('direct',$1) RETURNING id",[user.id]);const id=created.rows[0].id;
      await client.query('INSERT INTO direct_conversations(conversation_id,user_low,user_high) VALUES($1,$2,$3)',[id,low,high]);
      await client.query('INSERT INTO conversation_members(conversation_id,user_id) VALUES($1,$2),($1,$3)',[id,user.id,target]);
      if(!recipient.friend)await client.query('INSERT INTO message_requests(conversation_id,sender_id) VALUES($1,$2)',[id,user.id]);
      await client.query('COMMIT');return reply.code(201).send({id});
    }catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}
  });

  app.post('/api/conversations/:id/request-decision',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;
    const id=(request.params as {id:string}).id;
    const parsed=z.object({decision:z.enum(['accept','decline'])}).strict().safeParse(request.body);
    if(!parsed.success)return fail(reply,400,'INVALID_DECISION');
    const member=await membership(id,user.id);
    if(member?.requestDirection!=='incoming'||!member.otherId)return fail(reply,403,'CONVERSATION_FORBIDDEN');
    const otherId=member.otherId;
    const decision=parsed.data.decision==='accept'?'accepted':'declined';
    const [low,high]=user.id<otherId?[user.id,otherId]:[otherId,user.id];
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text||':'||$2::text,0))",[low,high]);
      const result=await client.query(`UPDATE message_requests r SET status=$3,decided_at=now()
        WHERE r.conversation_id=$1 AND r.sender_id=$2 AND r.status='pending' AND first_message_at IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=$4) OR (b.blocker_id=$4 AND b.blocked_id=$2))
        RETURNING r.conversation_id`,[id,otherId,decision,user.id]);
      await client.query('COMMIT');
      if(!result.rowCount)return fail(reply,409,'REQUEST_UNAVAILABLE');
    }catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}
    for(const target of [user.id,otherId])socketServer?.to(`user:${target}`).emit('conversation:request-decision',{conversationId:id,decision});
    return {ok:true};
  });

  app.post('/api/conversations/groups',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;
    const parsed=z.object({name:z.string().trim().min(2).max(80),memberIds:z.array(uuid).min(1).max(24),avatarAssetId:uuid.optional()}).strict().safeParse(request.body);if(!parsed.success)return fail(reply,400,'INVALID_GROUP');
    const ids=[user.id,...new Set(parsed.data.memberIds)];if(ids.length!==parsed.data.memberIds.length+1||parsed.data.memberIds.includes(user.id))return fail(reply,400,'INVALID_MEMBERS');
    const eligible=await pool.query(`SELECT u.id FROM users u WHERE u.id=ANY($1::uuid[]) AND u.banned_at IS NULL AND (u.suspended_until IS NULL OR u.suspended_until<=now())
      AND (u.email_verified_at IS NOT NULL OR u.access_approved_at IS NOT NULL)
      AND (u.privacy_profile='college' OR EXISTS(SELECT 1 FROM friendships f WHERE f.user_low=least($2::uuid,u.id) AND f.user_high=greatest($2::uuid,u.id)))`,[parsed.data.memberIds,user.id]);
    if(eligible.rowCount!==parsed.data.memberIds.length)return fail(reply,403,'USER_UNAVAILABLE');
    const blocks=await pool.query('SELECT 1 FROM user_blocks WHERE blocker_id=ANY($1::uuid[]) AND blocked_id=ANY($1::uuid[]) LIMIT 1',[ids]);if(blocks.rowCount)return fail(reply,403,'BLOCKED_MEMBERS');
    const client=await pool.connect();try{await client.query('BEGIN');
      if(parsed.data.avatarAssetId){
        const asset=await client.query(`SELECT 1 FROM media_assets a WHERE a.id=$1 AND a.owner_id=$2 AND a.mime_type LIKE 'image/%'
          AND NOT EXISTS(SELECT 1 FROM post_attachments p WHERE p.asset_id=a.id) AND NOT EXISTS(SELECT 1 FROM messages m WHERE m.asset_id=a.id)
          AND NOT EXISTS(SELECT 1 FROM conversations c WHERE c.avatar_asset_id=a.id) FOR UPDATE`,[parsed.data.avatarAssetId,user.id]);
        if(!asset.rowCount){await client.query('ROLLBACK');return fail(reply,400,'INVALID_GROUP_PICTURE');}
      }
      const created=await client.query("INSERT INTO conversations(kind,name,created_by,avatar_asset_id) VALUES('group',$1,$2,$3) RETURNING id",[parsed.data.name,user.id,parsed.data.avatarAssetId??null]);const id=created.rows[0].id;
      for(const memberId of ids)await client.query('INSERT INTO conversation_members(conversation_id,user_id,role) VALUES($1,$2,$3)',[id,memberId,memberId===user.id?'admin':'member']);await client.query('COMMIT');
      for(const target of parsed.data.memberIds)await notifyGroupMember(id,target,user.id);
      return reply.code(201).send({id});
    }catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}
  });

  app.get('/api/tech-hub/member-chat',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;
    const chat=await pool.query(`SELECT cc.conversation_id AS id FROM community_chats cc
      JOIN communities c ON c.id=cc.community_id JOIN conversation_members cm ON cm.conversation_id=cc.conversation_id
      WHERE c.slug='tech-hub' AND cm.user_id=$1`,[user.id]);
    return chat.rows[0]??fail(reply,403,'MEMBERSHIP_REQUIRED');
  });

  app.get('/api/conversations/:id',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const id=(request.params as {id:string}).id;const member=await membership(id,user.id);if(!member)return fail(reply,403,'CONVERSATION_FORBIDDEN');
    const found=await pool.query(`SELECT cm.user_id AS id,cm.role,cm.joined_at AS "joinedAt",cm.last_read_at AS "lastReadAt",
      CASE WHEN u.privacy_profile='private' THEN NULL ELSE u.visible_name END AS "visibleName",CASE WHEN u.privacy_profile='private' THEN NULL ELSE u.avatar_url END AS "avatarUrl",CASE WHEN u.privacy_profile='private' THEN NULL ELSE guild_primary_flair(u.id,u.flair) END AS flair
      FROM conversation_members cm JOIN users u ON u.id=cm.user_id WHERE cm.conversation_id=$1
        AND (cm.user_id=$2 OR NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=cm.user_id) OR (b.blocked_id=$2 AND b.blocker_id=cm.user_id)))
      ORDER BY cm.joined_at,cm.user_id`,[id,user.id]);
    return {...member,members:found.rows};
  });

  app.get('/api/conversations/:id/messages',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const id=(request.params as {id:string}).id;if(!await membership(id,user.id))return fail(reply,403,'CONVERSATION_FORBIDDEN');
    const parsed=z.object({cursor:z.string().optional(),limit:z.coerce.number().int().min(1).max(50).default(30)}).safeParse(request.query);if(!parsed.success)return fail(reply,400,'INVALID_CURSOR');const cursor=cursorDecode(parsed.data.cursor);if(cursor===false)return fail(reply,400,'INVALID_CURSOR');
    const found=await pool.query(`SELECT m.id,m.conversation_id AS "conversationId",m.sender_id AS "senderId",CASE WHEN u.privacy_profile='private' THEN NULL ELSE u.visible_name END AS "senderName",CASE WHEN u.privacy_profile='private' THEN NULL ELSE guild_primary_flair(u.id,u.flair) END AS "senderFlair",m.kind,m.body,m.asset_id AS "assetId",m.game_id AS "gameId",m.room_code AS "roomCode",m.created_at AS "createdAt",${replyPreview} AS "replyTo",
      (SELECT coalesce(json_agg(json_build_object('userId',cm.user_id,'readAt',cm.last_read_at)),'[]'::json) FROM conversation_members cm WHERE cm.conversation_id=m.conversation_id AND cm.user_id<>m.sender_id AND cm.last_read_at>=m.created_at
        AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=cm.user_id) OR (b.blocked_id=$2 AND b.blocker_id=cm.user_id))) AS "readBy"
      FROM messages m LEFT JOIN users u ON u.id=m.sender_id
      WHERE m.conversation_id=$1 AND m.deleted_at IS NULL AND ($3::uuid IS NULL OR (m.created_at,m.id)<(SELECT created_at,id FROM messages WHERE id=$3::uuid AND conversation_id=$1))
        AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=m.sender_id) OR (b.blocked_id=$2 AND b.blocker_id=m.sender_id))
      ORDER BY m.created_at DESC,m.id DESC LIMIT $4`,[id,user.id,cursor,parsed.data.limit+1]);
    const items=found.rows.slice(0,parsed.data.limit);return {items,nextCursor:found.rows.length>parsed.data.limit?cursorEncode(items.at(-1).id):null};
  });

  app.post('/api/conversations/:id/messages',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const id=(request.params as {id:string}).id;
    try{return reply.code(201).send(await createMessage(id,user.id,request.body));}catch(cause){const code=(cause as Error).message;if(['CONVERSATION_FORBIDDEN','MESSAGE_REQUEST_PENDING'].includes(code))return fail(reply,403,code);if(['INVALID_MESSAGE','INVALID_GAME_INVITE','INVALID_ATTACHMENT','INVALID_REPLY'].includes(code))return fail(reply,400,code);throw cause;}
  });

  app.post('/api/conversations/:id/read',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const id=(request.params as {id:string}).id;const member=await membership(id,user.id);if(!member)return fail(reply,403,'CONVERSATION_FORBIDDEN');if(member.requestStatus)return {ok:true};
    const updated=await pool.query('UPDATE conversation_members SET last_read_at=greatest(last_read_at,now()) WHERE conversation_id=$1 AND user_id=$2 RETURNING last_read_at',[id,user.id]);
    for(const target of await recipients(id,user.id))socketServer?.to(`user:${target}`).emit('message:read',{conversationId:id,userId:user.id,readAt:updated.rows[0].last_read_at});return {ok:true};
  });

  app.get('/api/conversations/:id/presence',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const id=(request.params as {id:string}).id;const member=await membership(id,user.id);if(!member)return fail(reply,403,'CONVERSATION_FORBIDDEN');if(member.requestStatus)return {onlineUserIds:[]};
    const allowed=await recipients(id,user.id),online=new Set(await redis.smembers('presence:users'));return {onlineUserIds:allowed.filter(value=>online.has(value))};
  });

  app.patch('/api/conversations/:id/mute',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const id=(request.params as {id:string}).id;if(!await membership(id,user.id))return fail(reply,403,'CONVERSATION_FORBIDDEN');
    const parsed=z.object({minutes:z.number().int().min(0).max(10080)}).strict().safeParse(request.body);if(!parsed.success)return fail(reply,400,'INVALID_MUTE');
    const updated=await pool.query("UPDATE conversation_members SET muted_until=CASE WHEN $3::int=0 THEN NULL ELSE now()+($3::int||' minutes')::interval END WHERE conversation_id=$1 AND user_id=$2 RETURNING muted_until AS \"mutedUntil\"",[id,user.id,parsed.data.minutes]);return updated.rows[0];
  });

  app.post('/api/conversations/:id/members',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const id=(request.params as {id:string}).id;const member=await membership(id,user.id);if(!member)return fail(reply,403,'CONVERSATION_FORBIDDEN');if(member.kind!=='group'||member.role!=='admin')return fail(reply,403,'ADMIN_REQUIRED');
    const parsed=z.object({userId:uuid}).strict().safeParse(request.body);if(!parsed.success)return fail(reply,400,'INVALID_USER');const target=parsed.data.userId;
    if(!await friends(user.id,target)||await blocked(user.id,target))return fail(reply,403,'FRIENDSHIP_REQUIRED');
    const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT id FROM conversations WHERE id=$1 FOR UPDATE',[id]);
      const acting=await client.query("SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND user_id=$2 AND role='admin'",[id,user.id]);if(!acting.rowCount){await client.query('ROLLBACK');return fail(reply,403,'ADMIN_REQUIRED');}
      const current=await client.query('SELECT user_id FROM conversation_members WHERE conversation_id=$1',[id]);if((current.rowCount??0)>=25){await client.query('ROLLBACK');return fail(reply,400,'GROUP_FULL');}
      const ids=current.rows.map(row=>row.user_id as string);const blocks=await client.query('SELECT 1 FROM user_blocks WHERE (blocker_id=$1 AND blocked_id=ANY($2::uuid[])) OR (blocked_id=$1 AND blocker_id=ANY($2::uuid[])) LIMIT 1',[target,ids]);if(blocks.rowCount){await client.query('ROLLBACK');return fail(reply,403,'BLOCKED_MEMBERS');}
      await client.query('INSERT INTO conversation_members(conversation_id,user_id) VALUES($1,$2)',[id,target]);await client.query('COMMIT');await notifyGroupMember(id,target,user.id);return reply.code(201).send({ok:true});
    }catch(cause:any){await client.query('ROLLBACK');if(cause?.code==='23505')return fail(reply,409,'ALREADY_MEMBER');throw cause;}finally{client.release();}
  });

  app.delete('/api/conversations/:id/members/:userId',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const {id,userId}=request.params as {id:string;userId:string};const member=await membership(id,user.id);if(!member)return fail(reply,403,'CONVERSATION_FORBIDDEN');if(member.kind!=='group')return fail(reply,400,'NOT_GROUP');if(member.membershipManaged)return fail(reply,403,'GUILD_MASTER_MEMBERSHIP_REQUIRED');if(!uuid.safeParse(userId).success)return fail(reply,400,'INVALID_USER');if(userId!==user.id&&member.role!=='admin')return fail(reply,403,'ADMIN_REQUIRED');
    const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT id FROM conversations WHERE id=$1 FOR UPDATE',[id]);const target=await client.query('SELECT role FROM conversation_members WHERE conversation_id=$1 AND user_id=$2 FOR UPDATE',[id,userId]);if(!target.rowCount){await client.query('ROLLBACK');return fail(reply,404,'MEMBER_NOT_FOUND');}
      const acting=await client.query('SELECT role FROM conversation_members WHERE conversation_id=$1 AND user_id=$2',[id,user.id]);if(!acting.rowCount||userId!==user.id&&acting.rows[0].role!=='admin'){await client.query('ROLLBACK');return fail(reply,403,'ADMIN_REQUIRED');}
      if(target.rows[0].role==='admin'){const count=await client.query("SELECT count(*)::int AS count FROM conversation_members WHERE conversation_id=$1 AND role='admin'",[id]);if(count.rows[0].count<=1){await client.query('ROLLBACK');return fail(reply,409,'LAST_ADMIN');}}
      await client.query('DELETE FROM conversation_members WHERE conversation_id=$1 AND user_id=$2',[id,userId]);await client.query('COMMIT');socketServer?.to(`user:${userId}`).emit('conversation:removed',{conversationId:id});return {ok:true};
    }catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}
  });

  app.patch('/api/conversations/:id/members/:userId',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const {id,userId}=request.params as {id:string;userId:string};const member=await membership(id,user.id);if(!member||member.kind!=='group'||member.role!=='admin')return fail(reply,403,'ADMIN_REQUIRED');if(!uuid.safeParse(userId).success)return fail(reply,400,'INVALID_USER');
    const parsed=z.object({role:z.enum(['admin','member'])}).strict().safeParse(request.body);if(!parsed.success)return fail(reply,400,'INVALID_ROLE');
    const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT id FROM conversations WHERE id=$1 FOR UPDATE',[id]);
      const acting=await client.query("SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND user_id=$2 AND role='admin'",[id,user.id]);if(!acting.rowCount){await client.query('ROLLBACK');return fail(reply,403,'ADMIN_REQUIRED');}
      const target=await client.query('SELECT role FROM conversation_members WHERE conversation_id=$1 AND user_id=$2',[id,userId]);if(!target.rowCount){await client.query('ROLLBACK');return fail(reply,404,'MEMBER_NOT_FOUND');}
      if(parsed.data.role==='member'&&target.rows[0].role==='admin'){const count=await client.query("SELECT count(*)::int AS count FROM conversation_members WHERE conversation_id=$1 AND role='admin'",[id]);if(count.rows[0].count<=1){await client.query('ROLLBACK');return fail(reply,409,'LAST_ADMIN');}}
      await client.query('UPDATE conversation_members SET role=$3 WHERE conversation_id=$1 AND user_id=$2',[id,userId,parsed.data.role]);await client.query('COMMIT');return {ok:true};
    }catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}
  });

  app.post('/api/messages/:id/report',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return fail(reply,400,'INVALID_ID');
    const message=await pool.query('SELECT conversation_id FROM messages WHERE id=$1 AND deleted_at IS NULL',[id]);if(!message.rowCount)return fail(reply,404,'MESSAGE_NOT_FOUND');if(!await membership(message.rows[0].conversation_id,user.id))return fail(reply,403,'CONVERSATION_FORBIDDEN');
    const parsed=z.object({reason:z.string().trim().min(3).max(500)}).strict().safeParse(request.body);if(!parsed.success)return fail(reply,400,'INVALID_REPORT');
    await pool.query('INSERT INTO message_reports(message_id,reporter_id,reason) VALUES($1,$2,$3) ON CONFLICT(message_id,reporter_id) DO UPDATE SET reason=EXCLUDED.reason',[id,user.id,parsed.data.reason]);return reply.code(202).send({ok:true});
  });
}
