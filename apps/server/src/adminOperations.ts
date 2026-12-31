import type {FastifyInstance,FastifyPluginAsync,FastifyReply,FastifyRequest} from 'fastify';
import {z} from 'zod';
import {pool,redis} from './db/clients.js';
import {guildMaster} from './adminSecurity.js';
import {audit,transaction} from './adminRoutes.js';
import {gameList,closeWaitingRoom} from './services/roomService.js';
import {autoJoinDefaults,invalidateAcademicMemberships} from './services/communityService.js';
import {lockGamingRankings,updateGamingRankings} from './gamingRankings.js';
import {insertTournament,tournamentDefinition,validTournamentSchedule} from './tournaments.js';
import {removeConversationAccess} from './messaging.js';
import {academicAdminRoutes} from './academic.js';
import {reputationAdminRoutes} from './reputation.js';
import {insertTechItem,techItemInput} from './techHub.js';
import {mailer} from './services/mailer.js';
import {notify} from './notifications.js';
import {deletableCommunity} from './services/permanentDeletion.js';

const uuid=z.string().uuid(),reason=z.string().trim().min(10).max(1000);
const fail=(reply:FastifyReply,status:number,code:string)=>reply.code(status).send({error:{code}});
const actor=(request:FastifyRequest)=>String((request as FastifyRequest & {adminId:string}).adminId);
export const adminOperations:FastifyPluginAsync=async(app:FastifyInstance)=>{
  app.addHook('preHandler',async(request,reply)=>{const account=await guildMaster(app,request,reply);if(account)(request as FastifyRequest & {adminId:string}).adminId=account.id;});
  academicAdminRoutes(app);
  reputationAdminRoutes(app);
  app.get('/appeals',async(request,reply)=>{
    const parsed=z.object({status:z.enum(['pending','reviewed']).default('pending'),offset:z.coerce.number().int().min(0).max(100000).default(0)}).safeParse(request.query);
    if(!parsed.success)return fail(reply,400,'INVALID_QUERY');
    const rows=await pool.query(`SELECT a.id,a.user_id AS "userId",u.visible_name AS "visibleName",
      a.restriction,a.statement,a.created_at AS "createdAt",a.decision,a.decided_at AS "decidedAt"
      FROM moderation_appeals a JOIN users u ON u.id=a.user_id WHERE (a.decision IS NULL)=($1='pending')
      ORDER BY a.created_at DESC,a.id DESC LIMIT 51 OFFSET $2`,[parsed.data.status,parsed.data.offset]);
    return {items:rows.rows.slice(0,50),hasMore:rows.rows.length>50};
  });
  app.post('/appeals/:id/decision',async(request,reply)=>{
    const id=uuid.safeParse((request.params as {id:string}).id);
    const parsed=z.object({decision:z.enum(['lifted','upheld']),confirm:z.literal('DECIDE'),reason}).strict().safeParse(request.body);
    if(!id.success||!parsed.success)return fail(reply,400,'INVALID_INPUT');
    const {decision}=parsed.data;
    const reviewed=await transaction(async client=>{
      const subject=await client.query(`SELECT a.user_id,u.email
        FROM moderation_appeals a JOIN users u ON u.id=a.user_id WHERE a.id=$1 FOR UPDATE OF u`,[id.data]);
      if(!subject.rowCount)return null;
      const decided=await client.query('UPDATE moderation_appeals SET decision=$2,decided_at=now() WHERE id=$1 AND decision IS NULL RETURNING user_id',[id.data,decision]);
      if(!decided.rowCount)return false;
      const userId=decided.rows[0].user_id as string;
      let lifted=false;
      if(decision==='lifted'){
        const restored=await client.query(`UPDATE users u SET banned_at=NULL,suspended_until=NULL FROM moderation_appeals a
          WHERE a.id=$1 AND a.user_id=u.id AND (
            (a.restriction='ban' AND u.banned_at=a.restriction_until)
            OR (a.restriction='suspension' AND u.banned_at IS NULL AND u.suspended_until=a.restriction_until AND u.suspended_until>now())
          ) RETURNING u.id`,[id.data]);
        lifted=Boolean(restored.rowCount);
      }
      await audit(client,actor(request),'appeal_'+decision,'user',userId,parsed.data.reason,{appealId:id.data,restrictionLifted:lifted});
      return {email:String(subject.rows[0].email),lifted};
    });
    if(reviewed===null)return fail(reply,404,'APPEAL_NOT_FOUND');
    if(reviewed===false)return fail(reply,409,'APPEAL_ALREADY_REVIEWED');
    const outcome=reviewed.lifted?'The appealed restriction has been lifted. Sign in again to use Guild.'
      :decision==='upheld'?'Guild Master reviewed the appeal and upheld the restriction.'
      :'Guild Master reviewed the appeal. The appealed restriction has already ended or changed.';
    try{await mailer.send(reviewed.email,'Guild moderation appeal reviewed',outcome,`<p>${outcome}</p>`);}
    catch{app.log.warn('Could not deliver moderation appeal decision email');}
    return {ok:true,restrictionLifted:reviewed.lifted};
  });
  app.post('/tech-club/publications',async(request,reply)=>{
    const parsed=z.object({item:techItemInput,reason}).strict().safeParse(request.body);
    if(!parsed.success||!['announcement','event'].includes(parsed.data.item.format))return fail(reply,400,'INVALID_TECH_ITEM');
    const id=await transaction(async client=>{
      const club=await client.query("SELECT id FROM communities WHERE slug='tech-hub' AND archived_at IS NULL");
      if(!club.rowCount)return null;
      const postId=await insertTechItem(client,club.rows[0].id,actor(request),parsed.data.item);
      await audit(client,actor(request),'tech_club_publish','post',postId,parsed.data.reason);
      return postId;
    });
    return id?reply.code(201).send({id}):fail(reply,404,'TECH_CLUB_NOT_FOUND');
  });
  app.get('/games',async()=>{const found=await pool.query('SELECT game_id,enabled,competitive_enabled,updated_at AS "updatedAt" FROM game_controls');return {items:gameList.map(game=>({...game,...found.rows.find(row=>row.game_id===game.id)}))};});
  app.patch('/games/:id',async(request,reply)=>{
    const id=String((request.params as {id:string}).id),body=z.object({enabled:z.boolean().optional(),competitiveEnabled:z.boolean().optional(),reason}).strict().safeParse(request.body);
    const game=gameList.find(item=>item.id===id);if(!game||!body.success||body.data.enabled===undefined&&body.data.competitiveEnabled===undefined)return fail(reply,400,'INVALID_INPUT');
    if(game.status!=='active'&&(body.data.enabled||body.data.competitiveEnabled))return fail(reply,409,'GAME_NOT_IMPLEMENTED');
    await transaction(async client=>{await client.query('UPDATE game_controls SET enabled=coalesce($2,enabled),competitive_enabled=coalesce($3,competitive_enabled),updated_by=$4,updated_at=now() WHERE game_id=$1',[id,body.data.enabled??null,body.data.competitiveEnabled??null,actor(request)]);
      await audit(client,actor(request),'game_control','game',id,body.data.reason,{enabled:body.data.enabled,competitiveEnabled:body.data.competitiveEnabled});});return {ok:true};
  });
  app.get('/rooms',async()=>{let cursor='0';const items=[];do{const [next,keys]=await redis.scan(cursor,'MATCH','room:*','COUNT',100);cursor=next;for(const key of keys){if(!/^room:[A-Z0-9]{6}$/.test(key))continue;const raw=await redis.get(key);if(raw)try{const room=JSON.parse(raw);items.push({code:room.code,gameId:room.gameId,status:room.status,visibility:room.visibility,players:room.players?.length??0,hostId:room.hostId});}catch{}}}while(cursor!=='0');return {items};});
  app.post('/rooms/:code/close',async(request,reply)=>{
    const code=String((request.params as {code:string}).code).toUpperCase(),body=z.object({reason,confirm:z.literal('CLOSE')}).safeParse(request.body);if(!/^[A-Z0-9]{6}$/.test(code)||!body.success)return fail(reply,400,'INVALID_INPUT');
    const result=await closeWaitingRoom(code);
    if(result.status==='missing')return fail(reply,404,'ROOM_NOT_FOUND');
    if(result.status==='active')return fail(reply,409,'ACTIVE_MATCH_CANNOT_BE_CLOSED_HERE');
    await transaction(client=>audit(client,actor(request),'room_close','room',code,body.data.reason,{gameId:result.gameId}));return {ok:true};
  });
  app.get('/matches',async()=>{const found=await pool.query(`SELECT g.id,g.game_id AS "gameId",g.room_code AS "roomCode",g.status,g.started_at AS "startedAt",g.ended_at AS "endedAt",
    (SELECT count(*)::int FROM game_reports r WHERE r.match_id=g.id) AS reports, e.match_id IS NOT NULL AS excluded
    FROM game_matches g LEFT JOIN leaderboard_exclusions e ON e.match_id=g.id ORDER BY g.started_at DESC LIMIT 100`);return {items:found.rows};});
  app.get('/leaderboards',async(request,reply)=>{const gameId=z.string().max(24).safeParse((request.query as {gameId?:string}).gameId??'slither');if(!gameId.success)return fail(reply,400,'INVALID_GAME');
    const found=await pool.query(`SELECT p.user_id AS id,u.visible_name AS "visibleName",count(*)::int AS matches,sum(p.score)::float8 AS score,sum(CASE WHEN p.winner THEN 1 ELSE 0 END)::int AS wins
      FROM game_match_participants p JOIN game_matches g ON g.id=p.match_id JOIN users u ON u.id=p.user_id LEFT JOIN leaderboard_exclusions e ON e.match_id=g.id
      WHERE g.game_id=$1 AND g.status='completed' AND e.match_id IS NULL GROUP BY p.user_id,u.visible_name ORDER BY wins DESC,score DESC LIMIT 100`,[gameId.data]);return {items:found.rows};});
  app.post('/matches/:id/exclusion',async(request,reply)=>{
    const id=uuid.safeParse((request.params as {id:string}).id),body=z.object({excluded:z.boolean(),reason,confirm:z.literal('UPDATE')}).strict().safeParse(request.body);if(!id.success||!body.success)return fail(reply,400,'INVALID_INPUT');
    const done=await transaction(async client=>{await lockGamingRankings(client);const match=await client.query('SELECT game_id,status FROM game_matches WHERE id=$1',[id.data]);if(!match.rowCount)return false;
      if(body.data.excluded)await client.query('INSERT INTO leaderboard_exclusions(match_id,reason,created_by) VALUES($1,$2,$3) ON CONFLICT(match_id) DO UPDATE SET reason=excluded.reason,created_by=excluded.created_by,created_at=now()',[id.data,body.data.reason,actor(request)]);
      else await client.query('DELETE FROM leaderboard_exclusions WHERE match_id=$1',[id.data]);
      await updateGamingRankings(client,{replayChess:match.rows[0].game_id==='chess'&&match.rows[0].status==='completed'});
      await audit(client,actor(request),body.data.excluded?'leaderboard_exclude':'leaderboard_restore','match',id.data,body.data.reason);return true;});return done?{ok:true}:fail(reply,404,'MATCH_NOT_FOUND');
  });
  app.get('/communities',async()=>{const found=await pool.query(`SELECT c.id,c.slug,c.name,c.description,c.type,c.visibility,c.rules,c.archived_at AS "archivedAt",count(m.id)::int AS members,
    (${deletableCommunity}) AS "canPermanentlyDelete"
    FROM communities c LEFT JOIN community_memberships m ON m.community_id=c.id GROUP BY c.id ORDER BY c.type,c.name LIMIT 200`);return {items:found.rows};});
  app.post('/communities',async(request,reply)=>{
    const body=z.object({slug:z.string().regex(/^[a-z0-9-]{3,80}$/),name:z.string().trim().min(3).max(120),description:z.string().max(1000).default(''),type:z.enum(['custom','interest','technical']),visibility:z.enum(['public','private']).default('public'),rules:z.string().max(5000).default(''),reason}).strict().safeParse(request.body);if(!body.success)return fail(reply,400,'INVALID_INPUT');
    const created=await transaction(async client=>{const found=await client.query('INSERT INTO communities(slug,name,description,type,visibility,rules,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',[body.data.slug,body.data.name,body.data.description,body.data.type,body.data.visibility,body.data.rules,actor(request)]);
      await audit(client,actor(request),'community_create','community',found.rows[0].id,body.data.reason);return found.rows[0];});return reply.code(201).send(created);
  });
  app.patch('/communities/:id',async(request,reply)=>{
    const id=uuid.safeParse((request.params as {id:string}).id),body=z.object({name:z.string().trim().min(3).max(120).optional(),description:z.string().max(1000).optional(),rules:z.string().max(5000).optional(),visibility:z.enum(['public','private']).optional(),reason}).strict().safeParse(request.body);if(!id.success||!body.success)return fail(reply,400,'INVALID_INPUT');
    const changed=await transaction(async client=>{const found=await client.query('SELECT type,slug FROM communities WHERE id=$1 FOR UPDATE',[id.data]);if(!found.rowCount)return false;
      if(found.rows[0].slug==='tech-hub'&&body.data.visibility==='private')return false;
      if(body.data.visibility&&['branch','year','division'].includes(found.rows[0].type)&&body.data.visibility!=='private')return false;
      await client.query('UPDATE communities SET name=coalesce($2,name),description=coalesce($3,description),rules=coalesce($4,rules),visibility=coalesce($5,visibility) WHERE id=$1',[id.data,body.data.name??null,body.data.description??null,body.data.rules??null,body.data.visibility??null]);
      await audit(client,actor(request),'community_edit','community',id.data,body.data.reason);return true;});return changed?{ok:true}:fail(reply,404,'COMMUNITY_NOT_FOUND_OR_PROTECTED');
  });
  app.post('/communities/:id/tech-membership', async (request, reply) => {
    const id = uuid.safeParse((request.params as {id:string}).id);
    const body = z.object({userId:uuid, decision:z.enum(['grant','revoke']), reason}).strict().safeParse(request.body);
    if (!id.success || !body.success) return fail(reply,400,'INVALID_INPUT');
    const {userId,decision} = body.data;
    const result = await transaction(async client => {
      const club = await client.query("SELECT c.id,cc.conversation_id FROM communities c JOIN community_chats cc ON cc.community_id=c.id WHERE c.id=$1 AND c.slug='tech-hub' AND c.archived_at IS NULL FOR UPDATE OF c",[id.data]);
      if (!club.rowCount) return 'missing';
      const user = await client.query('SELECT id FROM users WHERE id=$1 FOR KEY SHARE',[userId]);
      if (!user.rowCount) return 'missing';
      const changed = decision === 'grant'
        ? await client.query('INSERT INTO community_memberships(community_id,user_id) VALUES($1,$2) ON CONFLICT(community_id,user_id) DO NOTHING',[id.data,userId])
        : await client.query('DELETE FROM community_memberships WHERE community_id=$1 AND user_id=$2',[id.data,userId]);
      if (changed.rowCount) await audit(client,actor(request),`tech_membership_${decision}`,'community',id.data,body.data.reason,{userId});
      return {conversationId:club.rows[0].conversation_id as string,changed:Boolean(changed.rowCount)};
    });
    if(result==='missing')return fail(reply,404,'TECH_CLUB_OR_ACCOUNT_NOT_FOUND');
    if(decision==='revoke'&&result.changed)await removeConversationAccess(result.conversationId,userId);
    return {ok:true};
  });
  app.post('/communities/:id/archive',async(request,reply)=>{
    const id=uuid.safeParse((request.params as {id:string}).id),body=z.object({archived:z.boolean(),reason,confirm:z.literal('ARCHIVE')}).strict().safeParse(request.body);if(!id.success||!body.success)return fail(reply,400,'INVALID_INPUT');
    const changed=await transaction(async client=>{const found=await client.query('SELECT slug FROM communities WHERE id=$1 FOR UPDATE',[id.data]);if(!found.rowCount||['campus','tech-hub'].includes(found.rows[0].slug))return false;
      await client.query('UPDATE communities SET archived_at=CASE WHEN $2 THEN now() ELSE NULL END WHERE id=$1',[id.data,body.data.archived]);await audit(client,actor(request),body.data.archived?'community_archive':'community_restore','community',id.data,body.data.reason);return true;});return changed?{ok:true}:fail(reply,404,'COMMUNITY_NOT_FOUND_OR_PROTECTED');
  });
  app.post('/communities/:id/moderator',async(request,reply)=>{
    const id=uuid.safeParse((request.params as {id:string}).id),body=z.object({userId:uuid,role:z.literal('member'),reason}).strict().safeParse(request.body);if(!id.success||!body.success)return fail(reply,400,'INVALID_INPUT');
    const changed=await transaction(async client=>{const found=await client.query('SELECT id FROM community_memberships WHERE community_id=$1 AND user_id=$2 FOR UPDATE',[id.data,body.data.userId]);if(!found.rowCount)return false;
      await client.query('UPDATE community_memberships SET role=$3 WHERE community_id=$1 AND user_id=$2',[id.data,body.data.userId,body.data.role]);await audit(client,actor(request),'community_role','community',id.data,body.data.reason,{userId:body.data.userId,role:body.data.role});return true;});return changed?{ok:true}:fail(reply,404,'MEMBERSHIP_NOT_FOUND');
  });
  app.post('/communities/:id/eligibility',async(request,reply)=>{
    const id=uuid.safeParse((request.params as {id:string}).id),body=z.object({userId:uuid,decision:z.enum(['allow','deny']),reason}).strict().safeParse(request.body);if(!id.success||!body.success)return fail(reply,400,'INVALID_INPUT');
    const changed=await transaction(async client=>{const found=await client.query("SELECT id FROM communities WHERE id=$1 AND type IN ('branch','year','division') AND visibility='private'",[id.data]);if(!found.rowCount)return 'missing';
      const student=await client.query('SELECT 1 FROM users WHERE id=$1 AND branch IS NOT NULL AND admission_year IS NOT NULL',[body.data.userId]);if(!student.rowCount)return 'ineligible';
      await client.query(`INSERT INTO academic_eligibility_overrides(community_id,user_id,decision,reason,updated_by) VALUES($1,$2,$3,$4,$5)
        ON CONFLICT(community_id,user_id) DO UPDATE SET decision=excluded.decision,reason=excluded.reason,updated_by=excluded.updated_by,updated_at=now()`,[id.data,body.data.userId,body.data.decision,body.data.reason,actor(request)]);
      await audit(client,actor(request),'academic_eligibility','community',id.data,body.data.reason,{userId:body.data.userId,decision:body.data.decision});return 'changed';});
    if(changed==='missing')return fail(reply,404,'ACADEMIC_COMMUNITY_NOT_FOUND');if(changed==='ineligible')return fail(reply,403,'ACADEMIC_IDENTITY_REQUIRED');await invalidateAcademicMemberships(body.data.userId);const student=await pool.query('SELECT branch,admission_year FROM users WHERE id=$1',[body.data.userId]);if(student.rowCount)await autoJoinDefaults(body.data.userId,student.rows[0].branch,student.rows[0].admission_year);return {ok:true};
  });
  app.post('/communities/:id/pin',async(request,reply)=>{
    const id=uuid.safeParse((request.params as {id:string}).id),body=z.object({postId:uuid,pinned:z.boolean(),reason}).strict().safeParse(request.body);if(!id.success||!body.success)return fail(reply,400,'INVALID_INPUT');
    const changed=await transaction(async client=>{const found=await client.query('UPDATE posts SET pinned_at=CASE WHEN $3 THEN now() ELSE NULL END WHERE id=$1 AND community_id=$2 AND deleted_at IS NULL RETURNING id',[body.data.postId,id.data,body.data.pinned]);if(!found.rowCount)return false;
      await audit(client,actor(request),body.data.pinned?'pin_post':'unpin_post','post',body.data.postId,body.data.reason);return true;});return changed?{ok:true}:fail(reply,404,'POST_NOT_FOUND');
  });
  app.get('/tournaments',async()=>{const found=await pool.query(`SELECT t.id,t.title,t.game_id AS "gameId",t.starts_at AS "startsAt",t.status,t.rules,
    t.scope,t.branch,t.team_size AS "teamSize",t.registration_deadline AS "registrationDeadline",count(e.user_id)::int AS entries
    FROM tournaments t LEFT JOIN tournament_entries e ON e.tournament_id=t.id GROUP BY t.id ORDER BY t.starts_at DESC LIMIT 100`);return {items:found.rows};});
  app.post('/tournaments',async(request,reply)=>{
    const body=tournamentDefinition.extend({scope:z.enum(['college','branch']).default('college'),branch:z.string().trim().min(1).max(40).optional(),reason})
      .strict().safeParse(request.body);
    if(!body.success||!validTournamentSchedule(body.data)||(body.data.scope==='branch')!==Boolean(body.data.branch))return fail(reply,400,'INVALID_INPUT');
    const id=await transaction(async client=>{
      if(body.data.branch){
        const branch=await client.query('SELECT 1 FROM users WHERE lower(branch)=lower($1) LIMIT 1',[body.data.branch]);
        if(!branch.rowCount)return null;
      }
      const id=await insertTournament(client,actor(request),body.data);
      await audit(client,actor(request),'tournament_create','tournament',id,body.data.reason,{scope:body.data.scope,teamSize:body.data.teamSize});
      return id;
    });
    return id?reply.code(201).send({id}):fail(reply,400,'UNKNOWN_BRANCH');
  });
  app.patch('/tournaments/:id',async(request,reply)=>{
    const id=uuid.safeParse((request.params as {id:string}).id),body=z.object({status:z.enum(['scheduled','open','cancelled']),startsAt:z.iso.datetime().optional(),
      registrationDeadline:z.iso.datetime().optional(),reason,confirm:z.literal('UPDATE')}).strict().safeParse(request.body);if(!id.success||!body.success)return fail(reply,400,'INVALID_INPUT');
    const changed=await transaction(async client=>{const found=await client.query(`UPDATE tournaments SET status=$2,starts_at=coalesce($3,starts_at),
      registration_deadline=coalesce($4,registration_deadline) WHERE id=$1 AND
        (status IN ('scheduled','open') OR status='running' AND $2='cancelled')
        AND coalesce($4,registration_deadline,starts_at)<=coalesce($3,starts_at)
      RETURNING scope,branch`,[id.data,body.data.status,body.data.startsAt??null,body.data.registrationDeadline??null]);if(!found.rowCount)return null;
      await audit(client,actor(request),'tournament_update','tournament',id.data,body.data.reason,{status:body.data.status});return found.rows[0];});
    if(!changed)return fail(reply,409,'TOURNAMENT_NOT_EDITABLE');
    if(body.data.status==='open'&&['college','branch'].includes(changed.scope)){
      const eligible=await pool.query(`SELECT id FROM users WHERE role='student' AND email_verified_at IS NOT NULL
        AND banned_at IS NULL AND (suspended_until IS NULL OR suspended_until<=now())
        AND ($1::text='college' OR lower(branch)=lower($2))`,[changed.scope,changed.branch]);
      for(let index=0;index<eligible.rows.length;index+=25){
        await Promise.all(eligible.rows.slice(index,index+25).map(user=>notify(user.id,actor(request),'game_invite',id.data,
          'Registration is open for a Guild tournament.','/gaming?tournament='+id.data)));
      }
    }
    return {ok:true};
  });
};
