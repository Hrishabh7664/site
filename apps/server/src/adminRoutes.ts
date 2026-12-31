import type {FastifyInstance,FastifyPluginAsync,FastifyReply,FastifyRequest} from 'fastify';
import {z} from 'zod';
import type {PoolClient} from 'pg';
import type {Server} from 'socket.io';
import {pool,redis} from './db/clients.js';
import {guildMaster} from './adminSecurity.js';
import {presenceSnapshot} from './services/roomService.js';
import {settingKeys,validSetting} from './platformPolicy.js';
import {deleteAccount,deleteCommunity,deleteContent,deletionReasons} from './services/permanentDeletion.js';
import {drainMediaCleanup} from './services/mediaCleanup.js';

const uuid=z.string().uuid(),reason=z.string().trim().min(10).max(1000);
const fail=(reply:FastifyReply,status:number,code:string)=>reply.code(status).send({error:{code}});
const adminId=(request:FastifyRequest)=>String((request as FastifyRequest & {adminId:string}).adminId);
let liveIO:Server|undefined;
export function setAdminIO(io:Server){liveIO=io;}
export async function audit(client:PoolClient,actor:string,action:string,targetType:string,targetId:string,why:string,details:object={}){
  await client.query('INSERT INTO admin_audit(actor_id,action,target_type,target_id,reason,details) VALUES($1,$2,$3,$4,$5,$6)',[actor,action,targetType,targetId,why,JSON.stringify(details)]);
}
export async function transaction<T>(fn:(client:PoolClient)=>Promise<T>){const client=await pool.connect();try{await client.query('BEGIN');const value=await fn(client);await client.query('COMMIT');return value;}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}}
async function probe(url:string|undefined){if(!url)return null;try{return (await fetch(url,{signal:AbortSignal.timeout(1500)})).ok;}catch{return false;}}

const reportsSql=`SELECT r.id,'post' AS source,r.reason,r.created_at AS "createdAt",r.post_id AS "targetId",left(p.body,500) AS excerpt,
  CASE WHEN p.anonymous THEN NULL ELSE p.author_id END AS "subjectId",d.status
  FROM post_reports r JOIN posts p ON p.id=r.post_id LEFT JOIN admin_report_decisions d ON d.source='post' AND d.report_id=r.id
  UNION ALL SELECT r.id,'comment',r.reason,r.created_at,r.comment_id,left(c.body,500),CASE WHEN c.anonymous THEN NULL ELSE c.author_id END,d.status
  FROM comment_reports r JOIN post_comments c ON c.id=r.comment_id LEFT JOIN admin_report_decisions d ON d.source='comment' AND d.report_id=r.id
  UNION ALL SELECT r.id,'message',r.reason,r.created_at,r.message_id,left(m.body,500),m.sender_id,d.status
  FROM message_reports r JOIN messages m ON m.id=r.message_id LEFT JOIN admin_report_decisions d ON d.source='message' AND d.report_id=r.id
  UNION ALL SELECT r.id,'user',r.reason,r.created_at,r.reported_id,left(u.visible_name,500),r.reported_id,d.status
  FROM user_reports r JOIN users u ON u.id=r.reported_id LEFT JOIN admin_report_decisions d ON d.source='user' AND d.report_id=r.id
  UNION ALL SELECT r.id,'community',r.reason,r.created_at,r.community_id,left(c.name,500),NULL,d.status
  FROM community_reports r JOIN communities c ON c.id=r.community_id LEFT JOIN admin_report_decisions d ON d.source='community' AND d.report_id=r.id
  UNION ALL SELECT r.id,'game',r.reason,r.created_at,r.match_id,left(g.game_id||' / '||g.room_code,500),r.reported_id,d.status
  FROM game_reports r JOIN game_matches g ON g.id=r.match_id LEFT JOIN admin_report_decisions d ON d.source='game' AND d.report_id=r.id`;
const sourceTables={comment:{table:'comment_reports',column:'comment_id'},post:{table:'post_reports',column:'post_id'},message:{table:'message_reports',column:'message_id'},user:{table:'user_reports',column:'reported_id'},community:{table:'community_reports',column:'community_id'},game:{table:'game_reports',column:'match_id'}} as const;

export const adminRoutes:FastifyPluginAsync=async(app:FastifyInstance)=>{
  app.addHook('preHandler',async(request,reply)=>{const account=await guildMaster(app,request,reply);if(account)(request as FastifyRequest & {adminId:string}).adminId=account.id;});
  const permanent = z.object({reason:z.enum(deletionReasons),confirm:z.literal('DELETE')}).strict();
  app.delete('/content/:type/:id',async(request,reply)=>{
    const target=z.object({type:z.enum(['post','comment','attachment']),id:uuid}).safeParse(request.params);
    const body=permanent.safeParse(request.body);
    if(!target.success||!body.success)return fail(reply,400,'DELETION_CONFIRMATION_REQUIRED');
    const {type,id}=target.data;
    const deleted=await transaction(async client=>{
      if(!await deleteContent(client,type,id))return false;
      await audit(client,adminId(request),'permanent_deletion',type,id,body.data.reason);
      return true;
    });
    if(!deleted)return fail(reply,404,'CONTENT_NOT_FOUND');
    void drainMediaCleanup().catch(()=>request.log.warn('Media cleanup will retry'));
    return {ok:true};
  });
  app.delete('/communities/:id',async(request,reply)=>{
    const id=uuid.safeParse((request.params as {id:string}).id);
    const body=permanent.safeParse(request.body);
    if(!id.success||!body.success)return fail(reply,400,'DELETION_CONFIRMATION_REQUIRED');
    const result=await transaction(async client=>{
      const status=await deleteCommunity(client,id.data);
      if(status==='deleted')await audit(client,adminId(request),'permanent_deletion','community',id.data,body.data.reason);
      return status;
    });
    if(result==='missing')return fail(reply,404,'COMMUNITY_NOT_FOUND');
    if(result==='protected')return fail(reply,409,'PROTECTED_COMMUNITY');
    void drainMediaCleanup().catch(()=>request.log.warn('Media cleanup will retry'));
    return {ok:true};
  });
  app.delete('/users/:id',async(request,reply)=>{
    const id=uuid.safeParse((request.params as {id:string}).id);
    const body=permanent.safeParse(request.body);
    if(!id.success||!body.success)return fail(reply,400,'DELETION_CONFIRMATION_REQUIRED');
    const result=await transaction(async client=>{
      const result=await deleteAccount(client,id.data);
      if(result==='deleted')await audit(client,adminId(request),'account_deletion','user',id.data,body.data.reason);
      return result;
    });
    if(result==='protected')return fail(reply,403,'GUILD_MASTER_PROTECTED');
    if(result==='missing')return fail(reply,404,'USER_NOT_FOUND');
    liveIO?.in(`user:${id.data}`).disconnectSockets(true);
    try {
      await redis.multi().set(`account:deleted:${id.data}`,'1','EX',3600).publish('guild:account-deleted',id.data).exec();
    } catch {
      request.log.warn('Could not deliver arcade account disconnect');
    }
    void drainMediaCleanup().catch(()=>request.log.warn('Media cleanup will retry'));
    return {ok:true};
  });
  app.get('/overview',async()=>{
    const [counts,presence,communityActivity,db,redisHealth,webHealth,gatewayHealth,gameHealth]=await Promise.all([
      pool.query(`SELECT
        (SELECT count(*)::int FROM users WHERE role<>'super_admin') AS students,
        (SELECT count(*)::int FROM users WHERE role<>'super_admin' AND email_verified_at IS NOT NULL) AS verified,
        (SELECT count(*)::int FROM posts WHERE deleted_at IS NULL) AS posts,
        (SELECT count(*)::int FROM confessions cf JOIN posts p ON p.id=cf.post_id WHERE p.deleted_at IS NULL) AS confessions,
        (SELECT count(*)::int FROM users WHERE banned_at IS NOT NULL) AS banned,
        (SELECT count(*)::int FROM users WHERE suspended_until>now()) AS suspended,
        (SELECT count(*)::int FROM (${reportsSql}) reports WHERE status IS NULL) AS "pendingReports"`),
      presenceSnapshot(),pool.query("SELECT c.id,c.name,count(p.id)::int AS posts FROM communities c LEFT JOIN posts p ON p.community_id=c.id AND p.deleted_at IS NULL AND p.created_at>now()-interval '7 days' GROUP BY c.id ORDER BY posts DESC,c.name LIMIT 8"),
      pool.query('SELECT 1').then(()=>true).catch(()=>false),redis.ping().then(()=>true).catch(()=>false),
      probe(process.env.ADMIN_WEB_HEALTH_URL),probe(process.env.ADMIN_GATEWAY_HEALTH_URL),probe(process.env.ADMIN_GAME_HEALTH_URL)
    ]);
    return {...counts.rows[0],...presence,communityActivity:communityActivity.rows,health:{database:db,redis:redisHealth,api:true,web:webHealth,gateway:gatewayHealth,gameServer:gameHealth}};
  });
  app.get('/reports',async(request,reply)=>{
    const input=z.object({source:z.enum(['post','comment','message','user','community','game']).optional(),status:z.enum(['pending','dismissed','resolved','all']).default('pending'),limit:z.coerce.number().int().min(1).max(100).default(50)}).safeParse(request.query);
    if(!input.success)return fail(reply,400,'INVALID_FILTER');
    const found=await pool.query(`SELECT * FROM (${reportsSql}) reports WHERE ($1::text IS NULL OR source=$1) AND ($2='all' OR ($2='pending' AND status IS NULL) OR status=$2) ORDER BY "createdAt" DESC LIMIT $3`,[input.data.source??null,input.data.status,input.data.limit]);return {items:found.rows};
  });
  app.post('/reports/:source/:id/decision',async(request,reply)=>{
    const params=z.object({source:z.enum(['post','comment','message','user','community','game']),id:uuid}).safeParse(request.params);
    const body=z.object({decision:z.enum(['dismiss','remove']),reason,confirm:z.string().optional()}).strict().safeParse(request.body);
    if(!params.success||!body.success)return fail(reply,400,'INVALID_INPUT');
    const {source,id}=params.data,{decision}=body.data;if(decision==='remove'&&body.data.confirm!=='REMOVE')return fail(reply,409,'CONFIRM_REMOVE');
    const table=sourceTables[source];const result=await transaction(async client=>{
      const report=await client.query(`SELECT ${table.column} AS target FROM ${table.table} WHERE id=$1 FOR UPDATE`,[id]);if(!report.rowCount)return false;
      const target=String(report.rows[0].target);
      if(decision==='remove'){
        if(source==='post')await client.query('UPDATE posts SET deleted_at=coalesce(deleted_at,now()) WHERE id=$1',[target]);
        else if(source==='comment')await client.query('UPDATE post_comments SET deleted_at=coalesce(deleted_at,now()) WHERE id=$1',[target]);
        else if(source==='message')await client.query('UPDATE messages SET deleted_at=coalesce(deleted_at,now()) WHERE id=$1',[target]);
        else if(source==='community')await client.query('UPDATE communities SET archived_at=coalesce(archived_at,now()) WHERE id=$1',[target]);
        else return false;
      }
      await client.query(`INSERT INTO admin_report_decisions(source,report_id,status,decided_by,reason) VALUES($1,$2,$3,$4,$5)
        ON CONFLICT(source,report_id) DO UPDATE SET status=excluded.status,decided_by=excluded.decided_by,reason=excluded.reason,decided_at=now()`,
        [source,id,decision==='dismiss'?'dismissed':'resolved',adminId(request),body.data.reason]);
      await audit(client,adminId(request),`report_${decision}`,source,target,body.data.reason,{reportId:id});return true;
    });return result?{ok:true}:fail(reply,decision==='remove'?400:404,decision==='remove'?'ACTION_UNAVAILABLE':'REPORT_NOT_FOUND');
  });
  app.post('/posts/:id/reveal-author',async(request,reply)=>{
    const id=uuid.safeParse((request.params as {id:string}).id),body=z.object({reason}).safeParse(request.body);if(!id.success||!body.success)return fail(reply,400,'INVALID_INPUT');
    const result=await transaction(async client=>{
      const found=await client.query('SELECT a.user_id,u.visible_name FROM anonymous_post_authors a JOIN users u ON u.id=a.user_id JOIN posts p ON p.id=a.post_id AND p.anonymous=true WHERE a.post_id=$1',[id.data]);if(!found.rowCount)return null;
      await client.query('INSERT INTO anonymous_identity_audit(actor_id,post_id,reason) VALUES($1,$2,$3)',[adminId(request),id.data,body.data.reason]);
      await audit(client,adminId(request),'reveal_anonymous_author','post',id.data,body.data.reason);return {id:found.rows[0].user_id,visibleName:found.rows[0].visible_name};
    });return result??fail(reply,404,'ANONYMOUS_POST_NOT_FOUND');
  });
  app.get('/users',async(request,reply)=>{
    const input = z.object({
      q: z.string().trim().max(120).default(''),
      status: z.enum(['all','verified','unverified','suspended','banned']).default('all'),
      role: z.string().max(32).default('all'),
      limit: z.coerce.number().int().min(1).max(100).default(50),
      offset: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0)
    }).safeParse(request.query);
    if (!input.success) return fail(reply,400,'INVALID_FILTER');
    const {q,status,role,limit,offset} = input.data;
    const found = await pool.query(`SELECT id,email,name,visible_name AS "visibleName",flair,role,
      email_verified_at IS NOT NULL AS verified,suspended_until AS "suspendedUntil",banned_at AS "bannedAt",created_at AS "createdAt"
      FROM users
      WHERE role <> 'super_admin'
        AND ($1::text = '' OR position(lower($1) in lower(email)) > 0
          OR position(lower($1) in lower(name)) > 0 OR position(lower($1) in lower(visible_name)) > 0)
        AND ($2 = 'all' OR ($2 = 'verified' AND email_verified_at IS NOT NULL)
          OR ($2 = 'unverified' AND email_verified_at IS NULL)
          OR ($2 = 'suspended' AND suspended_until > now())
          OR ($2 = 'banned' AND banned_at IS NOT NULL))
        AND ($3 = 'all' OR role = $3)
      ORDER BY created_at DESC, id DESC LIMIT $4 OFFSET $5`, [q,status,role,limit+1,offset]);
    return {items: found.rows.slice(0,limit), hasMore: found.rows.length > limit};
  });
  app.get('/users/:id/history',async(request,reply)=>{const id=uuid.safeParse((request.params as {id:string}).id);if(!id.success)return fail(reply,400,'INVALID_USER');
    const [warnings,actions]=await Promise.all([pool.query('SELECT reason,created_at AS "createdAt" FROM admin_warnings WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50',[id.data]),pool.query("SELECT action,reason,created_at AS \"createdAt\" FROM admin_audit WHERE target_type='user' AND target_id=$1 ORDER BY created_at DESC LIMIT 100",[id.data])]);return {warnings:warnings.rows,actions:actions.rows};});
  app.post('/users/:id/action',async(request,reply)=>{
    const id=uuid.safeParse((request.params as {id:string}).id),body=z.object({action:z.enum(['warn','suspend','ban','restore','revoke_sessions','role','flair']),reason,confirm:z.string().optional(),hours:z.number().int().min(1).max(8760).optional(),role:z.literal('student').optional(),flair:z.string().trim().max(40).optional()}).strict().safeParse(request.body);
    if(!id.success||!body.success)return fail(reply,400,'INVALID_INPUT');const data=body.data;
    if(['suspend','ban','revoke_sessions'].includes(data.action)&&data.confirm!==data.action.toUpperCase())return fail(reply,409,'CONFIRM_ACTION');
    if(data.action==='role'&&!data.role||data.action==='flair'&&data.flair===undefined||data.action==='suspend'&&!data.hours)return fail(reply,400,'INVALID_INPUT');
    if(data.action==='flair'&&data.flair?.toLowerCase()==='guild master')return fail(reply,403,'RESERVED_FLAIR');
    if(data.action==='flair'&&data.flair?.toLowerCase()!=='campus head'){
      const reserved=await pool.query('SELECT 1 FROM achievement_catalog WHERE lower(label)=lower($1)',[data.flair??'']);
      if(reserved.rowCount)return fail(reply,403,'USE_ACHIEVEMENT_REVIEW');
    }
    if(data.action==='role'||data.action==='flair'){
      const identity=await pool.query('SELECT email FROM users WHERE id=$1',[id.data]);
      const head=/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*)?@tsdcem\.ac\.in$/.test(String(identity.rows[0]?.email??'').toLowerCase());
      if(head&&(data.action==='role'&&data.role!=='student'||data.action==='flair'&&data.flair!=='Campus Head')
        || !head&&data.action==='flair'&&data.flair?.toLowerCase()==='campus head')return fail(reply,403,'CAMPUS_HEAD_IDENTITY_PROTECTED');
    }
    const result=await transaction(async client=>{
      const found=await client.query('SELECT id,role FROM users WHERE id=$1 FOR UPDATE',[id.data]);if(!found.rowCount||found.rows[0].role==='super_admin'||id.data===adminId(request))return false;
      if(data.action==='warn')await client.query('INSERT INTO admin_warnings(user_id,actor_id,reason) VALUES($1,$2,$3)',[id.data,adminId(request),data.reason]);
      if(data.action==='suspend')await client.query("UPDATE users SET suspended_until=now()+($2::int * interval '1 hour'),banned_at=NULL WHERE id=$1",[id.data,data.hours]);
      if(data.action==='ban')await client.query('UPDATE users SET banned_at=now(),suspended_until=NULL WHERE id=$1',[id.data]);
      if(data.action==='restore')await client.query('UPDATE users SET banned_at=NULL,suspended_until=NULL WHERE id=$1',[id.data]);
      if(data.action==='revoke_sessions'||data.action==='suspend'||data.action==='ban')await client.query('UPDATE user_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',[id.data]);
      if(data.action==='role')await client.query('UPDATE users SET role=$2 WHERE id=$1',[id.data,data.role]);
      if(data.action==='flair')await client.query('UPDATE users SET flair=$2 WHERE id=$1',[id.data,data.flair||null]);
      await audit(client,adminId(request),data.action,'user',id.data,data.reason,{hours:data.hours,role:data.role,flair:data.flair});return true;
    });
    if(result&&['suspend','ban','revoke_sessions'].includes(data.action)){
      liveIO?.in(`user:${id.data}`).disconnectSockets(true);
      await redis.publish('guild:sessions-revoked',id.data)
        .catch(()=>request.log.warn('Could not deliver arcade session revocation'));
    }
    return result?{ok:true}:fail(reply,404,'USER_NOT_FOUND');
  });
  app.get('/settings',async()=>{const found=await pool.query('SELECT key,value,updated_at AS "updatedAt" FROM platform_settings ORDER BY key');return {items:found.rows};});
  app.patch('/settings/:key',async(request,reply)=>{
    const key=(request.params as {key:string}).key;if(!settingKeys.includes(key as typeof settingKeys[number]))return fail(reply,404,'SETTING_NOT_FOUND');
    const body=z.object({value:z.unknown(),reason}).strict().safeParse(request.body);if(!body.success||!validSetting(key as typeof settingKeys[number],body.data.value))return fail(reply,400,'INVALID_SETTING');
    await transaction(async client=>{await client.query('UPDATE platform_settings SET value=$2::jsonb,updated_by=$3,updated_at=now() WHERE key=$1',[key,JSON.stringify(body.data.value),adminId(request)]);await audit(client,adminId(request),'setting_change','setting',key,body.data.reason,{value:body.data.value});});return {ok:true};
  });
  app.get('/audit',async()=>{const found=await pool.query('SELECT id,action,target_type AS "targetType",target_id AS "targetId",reason,details,created_at AS "createdAt" FROM admin_audit ORDER BY id DESC LIMIT 100');return {items:found.rows};});
};
