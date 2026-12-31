import type {FastifyInstance,FastifyReply,FastifyRequest} from 'fastify';
import {z} from 'zod';
import {audit,transaction} from './adminRoutes.js';
import {session} from './auth.js';
import {pool} from './db/clients.js';

const uuid=z.string().uuid();
const code=z.string().regex(/^[a-z_]{1,40}$/);
const reason=z.string().trim().min(10).max(1000);
const fail=(reply:FastifyReply,status:number,code:string)=>reply.code(status).send({error:{code}});
const admin=(request:FastifyRequest)=>String((request as FastifyRequest&{adminId:string}).adminId);

export function reputationRoutes(app:FastifyInstance){
  app.get('/api/leaderboards/community',async(request,reply)=>{
    const user=await session(app,request);
    if(!user)return fail(reply,401,'UNAUTHORIZED');
    const filter=z.object({branch:z.string().trim().min(1).max(40).optional()}).strict().safeParse(request.query);
    if(!filter.success)return fail(reply,400,'INVALID_COMMUNITY_RANKING_FILTER');
    const {rows}=await pool.query(`SELECT u.id,u.visible_name AS "visibleName",u.branch,
      guild_primary_flair(u.id,u.flair) AS flair,r.points,r.upvotes,r.helpful_answers AS "helpfulAnswers",
      r.discussions,r.technical_contributions AS "technicalContributions",r.achievement_points AS "achievementPoints",
      row_number() OVER(ORDER BY r.points DESC,r.helpful_answers DESC,u.id)::int AS position
      FROM community_reputation r JOIN users u ON u.id=r.user_id
      WHERE u.email_verified_at IS NOT NULL AND u.role<>'super_admin' AND u.privacy_profile='college'
        AND u.banned_at IS NULL AND (u.suspended_until IS NULL OR u.suspended_until<=now())
        AND ($2::text IS NULL OR lower(u.branch)=lower($2))
        AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=u.id)
          OR (b.blocked_id=$1 AND b.blocker_id=u.id))
      ORDER BY position LIMIT 50`,[user.id,filter.data.branch??null]);
    return reply.header('Cache-Control','private, no-store').send({items:rows});
  });
}

// This group inherits the dedicated Guild Master authentication hook.
export function reputationAdminRoutes(app:FastifyInstance){
  app.get('/achievements',async()=>{
    const {rows}=await pool.query('SELECT code,label,manual FROM achievement_catalog ORDER BY priority DESC');
    return {items:rows};
  });

  app.get('/users/:id/achievements',async(request,reply)=>{
    const id=uuid.safeParse((request.params as {id:string}).id);
    if(!id.success)return fail(reply,400,'INVALID_STUDENT');
    const {rows}=await pool.query(`SELECT a.code,a.label,a.manual,g.awarded_at AS "awardedAt",
      g.expires_at AS "expiresAt",g.revoked_at AS "revokedAt",v.code IS NOT NULL AS active
      FROM achievement_catalog a LEFT JOIN achievement_grants g ON g.code=a.code AND g.user_id=$1
      LEFT JOIN active_achievements v ON v.code=a.code AND v.user_id=$1 ORDER BY a.priority DESC`,[id.data]);
    return {items:rows};
  });

  app.put('/users/:id/achievements/:code',async(request,reply)=>{
    const target=z.object({id:uuid,code}).safeParse(request.params);
    const body=z.object({action:z.enum(['grant','revoke']),expiresAt:z.iso.datetime().optional(),reason}).strict().safeParse(request.body);
    if(!target.success||!body.success||body.data.expiresAt&&Date.parse(body.data.expiresAt)<=Date.now())return fail(reply,400,'INVALID_ACHIEVEMENT_CHANGE');
    const input=body.data,{id,code:badge}=target.data;
    const outcome=await transaction(async client=>{
      const user=await client.query('SELECT 1 FROM users WHERE id=$1 AND role<>\'super_admin\' AND email_verified_at IS NOT NULL FOR SHARE',[id]);
      if(!user.rowCount)return 'missing';
      const definition=await client.query('SELECT manual FROM achievement_catalog WHERE code=$1',[badge]);
      if(!definition.rowCount)return 'missing';
      if(!definition.rows[0].manual)return 'reserved';
      if(input.action==='grant'){
        await client.query(`INSERT INTO achievement_grants(user_id,code,expires_at,granted_by) VALUES($1,$2,$3,$4)
          ON CONFLICT(user_id,code) DO UPDATE SET awarded_at=now(),expires_at=excluded.expires_at,revoked_at=NULL,granted_by=excluded.granted_by`,
        [id,badge,input.expiresAt??null,admin(request)]);
      }else{
        await client.query(`INSERT INTO achievement_grants(user_id,code,revoked_at,granted_by) VALUES($1,$2,now(),$3)
          ON CONFLICT(user_id,code) DO UPDATE SET revoked_at=now()`,[id,badge,admin(request)]);
      }
      await audit(client,admin(request),'achievement_'+input.action,'user',id,input.reason,{achievement:badge,expiresAt:input.expiresAt});
      return 'ok';
    });
    return outcome==='ok'?{ok:true}:outcome==='reserved'?fail(reply,403,'ACHIEVEMENT_SYSTEM_MANAGED'):fail(reply,404,'ACHIEVEMENT_OR_STUDENT_NOT_FOUND');
  });

  app.put('/posts/:id/technical-credit',async(request,reply)=>{
    const id=uuid.safeParse((request.params as {id:string}).id);
    const input=z.object({approved:z.boolean(),reason}).strict().safeParse(request.body);
    if(!id.success||!input.success)return fail(reply,400,'INVALID_TECHNICAL_CREDIT');
    const granted=await transaction(async client=>{
      const post=await client.query(`SELECT 1 FROM tech_hub_items t JOIN posts p ON p.id=t.post_id
        WHERE t.post_id=$1 AND t.format IN ('project','resource') AND p.deleted_at IS NULL AND NOT p.anonymous FOR UPDATE OF p,t`,[id.data]);
      if(!post.rowCount)return false;
      if(input.data.approved)await client.query(`INSERT INTO technical_reputation_approvals(post_id,approved_by) VALUES($1,$2)
        ON CONFLICT(post_id) DO NOTHING`,[id.data,admin(request)]);
      else await client.query('DELETE FROM technical_reputation_approvals WHERE post_id=$1',[id.data]);
      await audit(client,admin(request),input.data.approved?'technical_credit_grant':'technical_credit_revoke','post',id.data,input.data.reason);
      return true;
    });
    return granted?{ok:true}:fail(reply,404,'TECHNICAL_CONTRIBUTION_NOT_FOUND');
  });
}
