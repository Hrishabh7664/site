import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { pool } from './db/clients.js';
import { session } from './auth.js';

const tag=z.string().trim().min(1).max(40);
const tags=z.array(tag).max(20).refine(items=>new Set(items.map(item=>item.toLowerCase())).size===items.length);
const settings=z.object({optIn:z.boolean(),hobbies:tags,games:tags,technicalInterests:tags,careerGoals:tags,personalityPreferences:tags}).strict();
type Settings=z.infer<typeof settings>;
const keys:[keyof Settings,string,number][]=[['hobbies','Hobbies',2],['games','Games',1],['technicalInterests','Technical interests',3],['careerGoals','Career goals',2],['personalityPreferences','Personality preferences',1]];
function fail(reply:FastifyReply,status:number,code:string){return reply.code(status).send({error:{code,message:code.replaceAll('_',' ')}});}
async function actor(app:FastifyInstance,request:FastifyRequest,reply:FastifyReply){const user=await session(app,request);if(!user){fail(reply,401,'UNAUTHORIZED');return null;}return user;}
function normalized(items:string[]){return new Map(items.map(item=>[item.toLowerCase(),item]));}
function overlap(first:string[],second:string[]){const lookup=normalized(second);return [...normalized(first).keys()].filter(key=>lookup.has(key)).map(key=>lookup.get(key)!);}
function dailyTie(day:string,viewer:string,candidate:string){return createHash('sha256').update(`${day}:${viewer}:${candidate}`).digest('hex');}
async function own(id:string){const found=await pool.query(`SELECT u.privacy_profile AS "privacyProfile",u.interests,u.skills,
    coalesce(d.opt_in,false) AS "optIn",coalesce(d.hobbies,'{}'::text[]) AS hobbies,coalesce(d.games,'{}'::text[]) AS games,
    coalesce(d.technical_interests,'{}'::text[]) AS "technicalInterests",coalesce(d.career_goals,'{}'::text[]) AS "careerGoals",
    coalesce(d.personality_preferences,'{}'::text[]) AS "personalityPreferences"
    FROM users u LEFT JOIN discovery_preferences d ON d.user_id=u.id WHERE u.id=$1`,[id]);return found.rows[0] as Settings&{privacyProfile:string;interests:string[];skills:string[]};}

export function discoveryRoutes(app:FastifyInstance){
  app.get('/api/discovery/me',async(request,reply)=>{const user=await actor(app,request,reply);return user?own(user.id):reply;});
  app.put('/api/discovery/me',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const parsed=settings.safeParse(request.body);if(!parsed.success)return fail(reply,400,'INVALID_DISCOVERY_SETTINGS');
    const value=parsed.data;const client=await pool.connect();try{await client.query('BEGIN');
    const profile=await client.query('SELECT privacy_profile FROM users WHERE id=$1 FOR UPDATE',[user.id]);
    if(value.optIn&&profile.rows[0]?.privacy_profile!=='college'){await client.query('ROLLBACK');return fail(reply,400,'COLLEGE_PROFILE_REQUIRED');}
    await client.query(`INSERT INTO discovery_preferences(user_id,opt_in,hobbies,games,technical_interests,career_goals,personality_preferences)
      VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(user_id) DO UPDATE SET opt_in=EXCLUDED.opt_in,hobbies=EXCLUDED.hobbies,games=EXCLUDED.games,
      technical_interests=EXCLUDED.technical_interests,career_goals=EXCLUDED.career_goals,personality_preferences=EXCLUDED.personality_preferences,updated_at=now()`,
      [user.id,value.optIn,value.hobbies,value.games,value.technicalInterests,value.careerGoals,value.personalityPreferences]);await client.query('COMMIT');
    }catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}return own(user.id);
  });
  app.get('/api/discovery/recommendations',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const profile=await own(user.id);if(!profile.optIn||profile.privacyProfile!=='college')return fail(reply,403,'DISCOVERY_OPT_IN_REQUIRED');
    const parsed=z.object({mode:z.enum(['daily','all']).default('daily')}).safeParse(request.query);if(!parsed.success)return fail(reply,400,'INVALID_QUERY');
    const found=await pool.query(`SELECT u.id,u.visible_name AS "visibleName",u.avatar_url AS "avatarUrl", guild_primary_flair(u.id,u.flair) AS flair,u.branch,u.interests,u.skills,
      d.hobbies,d.games,d.technical_interests AS "technicalInterests",d.career_goals AS "careerGoals",d.personality_preferences AS "personalityPreferences"
      FROM discovery_preferences d JOIN users u ON u.id=d.user_id
      WHERE d.opt_in AND u.id<>$1 AND u.privacy_profile='college' AND (u.email_verified_at IS NOT NULL OR u.access_approved_at IS NOT NULL)
      AND u.banned_at IS NULL AND (u.suspended_until IS NULL OR u.suspended_until<=now())
      AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=u.id) OR (b.blocked_id=$1 AND b.blocker_id=u.id))
      AND NOT EXISTS(SELECT 1 FROM friendships f WHERE f.user_low=least($1::uuid,u.id) AND f.user_high=greatest($1::uuid,u.id))
      AND NOT EXISTS(SELECT 1 FROM friend_requests r WHERE r.status='pending' AND ((r.sender_id=$1 AND r.receiver_id=u.id) OR (r.sender_id=u.id AND r.receiver_id=$1)))
      ORDER BY u.id LIMIT 500`,[user.id]);
    const day=new Date().toISOString().slice(0,10);
    const items=found.rows.map(candidate=>{
      const interests=overlap(profile.interests,candidate.interests),skills=overlap(profile.skills,candidate.skills);
      const shared:Record<string,string[]>={Interests:interests,Skills:skills};
      let score=interests.length*3+skills.length*3;
      for(const [key,label,weight] of keys){shared[label]=overlap(profile[key] as string[],candidate[key] as string[]);score+=shared[label].length*weight;}
      const first=Object.values(shared).flat()[0];return {id:candidate.id,visibleName:candidate.visibleName,avatarUrl:candidate.avatarUrl,flair:candidate.flair,branch:candidate.branch,shared,score,
        explanation:first?`Shared interest: ${first}`:'',conversationStarter:first?`Ask about ${first}.`:'',tie:dailyTie(day,user.id,candidate.id)};
    }).filter(item=>item.score>0);
    items.sort((a,b)=>b.score-a.score||(parsed.data.mode==='daily'?a.tie.localeCompare(b.tie):a.id.localeCompare(b.id)));
    return {date:day,items:items.slice(0,parsed.data.mode==='daily'?5:20).map(({tie,...item})=>item)};
  });
  app.get('/api/discovery/groups',async(request,reply)=>{
    const user=await actor(app,request,reply);if(!user)return reply;const profile=await own(user.id);if(!profile.optIn||profile.privacyProfile!=='college')return fail(reply,403,'DISCOVERY_OPT_IN_REQUIRED');
    const terms=[...profile.interests,...profile.skills,...profile.hobbies,...profile.games,...profile.technicalInterests].map(value=>value.toLowerCase());
    if(!terms.length)return {items:[]};
    const groups=await pool.query(`SELECT c.slug,c.name,c.description,c.type,
      EXISTS(SELECT 1 FROM community_memberships m WHERE m.community_id=c.id AND m.user_id=$1) AS joined
      FROM communities c WHERE c.visibility='public' AND c.type IN ('interest','technical') ORDER BY c.name LIMIT 200`,[user.id]);
    return {items:groups.rows.map(row=>({...row,sharedTags:terms.filter(term=>`${row.name} ${row.description}`.toLowerCase().includes(term))})).filter(row=>row.sharedTags.length).slice(0,10)};
  });
}
