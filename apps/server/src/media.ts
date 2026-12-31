import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { pool } from './db/clients.js';
import { session } from './auth.js';
import { detectMime, mediaStorage } from './services/mediaStorage.js';
import { drainMediaCleanup, enqueueMediaDeletion } from './services/mediaCleanup.js';
import { ensureAcademicMemberships } from './services/communityService.js';
import {setting} from './platformPolicy.js';

function fail(reply:FastifyReply,status:number,code:string){return reply.code(status).send({error:{code,message:code.replaceAll('_',' ')}});}
async function user(app:FastifyInstance,request:FastifyRequest,reply:FastifyReply){const account=await session(app,request);if(!account){fail(reply,401,'UNAUTHORIZED');return null;}await ensureAcademicMemberships(account.id);return account;}
export function mediaRoutes(app:FastifyInstance){
  app.addContentTypeParser('application/octet-stream',{parseAs:'buffer'},(_request,body,done)=>done(null,body));
  app.post('/api/media',{bodyLimit:5242880},async(request,reply)=>{
    const account=await user(app,request,reply);if(!account)return reply;
    const data=request.body;if(!Buffer.isBuffer(data)||data.length<1||data.length>Number(await setting('max_upload_bytes')))return fail(reply,400,'INVALID_SIZE');
    const mime=detectMime(data);if(!mime)return fail(reply,400,'INVALID_FILE_TYPE');
    const staged=await pool.query(`SELECT count(*)::int AS count FROM media_assets a WHERE a.owner_id=$1 AND a.created_at>now()-interval '1 day' AND NOT EXISTS(SELECT 1 FROM post_attachments pa WHERE pa.asset_id=a.id) AND NOT EXISTS(SELECT 1 FROM messages msg WHERE msg.asset_id=a.id) AND NOT EXISTS(SELECT 1 FROM conversations c WHERE c.avatar_asset_id=a.id)`,[account.id]);
    if(staged.rows[0].count>=20)return fail(reply,429,'STAGED_UPLOAD_LIMIT');
    let raw=String(request.headers['x-file-name']??'attachment');try{raw=decodeURIComponent(raw);}catch{}
    const filename=raw.replace(/[\\/\x00-\x1f\x7f]/g,'_').slice(0,160)||'attachment';
    const id=randomUUID();await mediaStorage.put(id,data);
    try{await pool.query('INSERT INTO media_assets(id,owner_id,storage_key,filename,mime_type,byte_size) VALUES($1,$2,$3,$4,$5,$6)',[id,account.id,id,filename,mime,data.length]);}
    catch(cause){try{await mediaStorage.delete(id);}catch{await pool.query('INSERT INTO media_cleanup_jobs(storage_key) VALUES($1) ON CONFLICT DO NOTHING',[id]);}throw cause;}
    return reply.code(201).send({id,filename,mimeType:mime,byteSize:data.length});
  });

  app.get('/api/media/:id',async(request,reply)=>{
    const account=await user(app,request,reply);if(!account)return reply;
    const id=(request.params as {id:string}).id;if(!z.string().uuid().safeParse(id).success)return fail(reply,400,'INVALID_ID');
    const found=await pool.query(`SELECT a.storage_key,a.filename,a.mime_type,a.owner_id,p.id AS post_id,p.deleted_at,c.visibility,c.slug AS community_slug,m.id AS membership_id,
      msg.id AS message_id,msg.deleted_at AS message_deleted_at,mcm.user_id AS message_member_id,
      gc.id AS group_id,gcm.user_id AS group_member_id,
      EXISTS(SELECT 1 FROM community_chats cc WHERE cc.conversation_id=msg.conversation_id) AS managed_chat,
      EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=msg.sender_id) OR (b.blocked_id=$2 AND b.blocker_id=msg.sender_id)) AS message_blocked,
      EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=coalesce(p.author_id,apa.user_id)) OR (b.blocked_id=$2 AND b.blocker_id=coalesce(p.author_id,apa.user_id))) AS is_blocked
      FROM media_assets a LEFT JOIN post_attachments pa ON pa.asset_id=a.id LEFT JOIN posts p ON p.id=pa.post_id
      LEFT JOIN anonymous_post_authors apa ON apa.post_id=p.id
      LEFT JOIN messages msg ON msg.asset_id=a.id LEFT JOIN conversation_members mcm ON mcm.conversation_id=msg.conversation_id AND mcm.user_id=$2
      LEFT JOIN communities c ON c.id=p.community_id LEFT JOIN community_memberships m ON m.community_id=p.community_id AND m.user_id=$2
      LEFT JOIN conversations gc ON gc.avatar_asset_id=a.id LEFT JOIN conversation_members gcm ON gcm.conversation_id=gc.id AND gcm.user_id=$2
      WHERE a.id=$1`,[id,account.id]);
    const asset=found.rows[0];if(!asset)return fail(reply,404,'MEDIA_NOT_FOUND');
    const postAllowed=asset.post_id&&!asset.deleted_at&&!asset.is_blocked&&(asset.visibility!=='private'||asset.membership_id);
    const messageAllowed=asset.message_id&&!asset.message_deleted_at&&asset.message_member_id&&!asset.message_blocked;
    if((asset.community_slug==='tech-hub'&&!postAllowed)||(asset.managed_chat&&!messageAllowed))return fail(reply,403,'MEDIA_PRIVATE');
    if(asset.group_id&&!asset.group_member_id)return fail(reply,403,'MEDIA_PRIVATE');
    if(asset.owner_id!==account.id&&!postAllowed&&!messageAllowed&&!asset.group_member_id)return fail(reply,403,'MEDIA_PRIVATE');
    if(asset.post_id&&asset.deleted_at)return fail(reply,404,'MEDIA_NOT_FOUND');
    const data=await mediaStorage.get(asset.storage_key);
    reply.header('Content-Type',asset.mime_type).header('Content-Length',String(data.length)).header('X-Content-Type-Options','nosniff').header('Content-Security-Policy','sandbox').header('Cache-Control',(asset.community_slug==='tech-hub'||asset.group_id)?'private, no-store':'private, max-age=300');
    return reply.send(data);
  });

  app.delete('/api/media/:id',async(request,reply)=>{
    const account=await user(app,request,reply);if(!account)return reply;
    const id=(request.params as {id:string}).id;if(!z.string().uuid().safeParse(id).success)return fail(reply,400,'INVALID_ID');
    const client=await pool.connect();try{await client.query('BEGIN');
      const result=await client.query('DELETE FROM media_assets WHERE id=$1 AND owner_id=$2 AND NOT EXISTS(SELECT 1 FROM post_attachments WHERE asset_id=$1) AND NOT EXISTS(SELECT 1 FROM messages WHERE asset_id=$1) AND NOT EXISTS(SELECT 1 FROM conversations WHERE avatar_asset_id=$1) RETURNING storage_key',[id,account.id]);
      if(!result.rowCount){await client.query('ROLLBACK');return fail(reply,404,'MEDIA_NOT_FOUND');}
      await enqueueMediaDeletion(client,[result.rows[0].storage_key]);await client.query('COMMIT');
    }catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}
    void drainMediaCleanup().catch(()=>app.log.error('Media cleanup scheduling failed'));
    return {ok:true};
  });
}
