import {createHash,createHmac,randomInt,timingSafeEqual} from 'node:crypto';
import type {FastifyInstance,FastifyReply,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {pool,redis} from './db/clients.js';
import {challengeSecret,jwtSecret} from './config.js';
import {session} from './auth.js';
import {mailer} from './services/mailer.js';

export const GUILD_MASTER_EMAIL='guild3935@gmail.com';
type Purpose='bootstrap'|'login'|'reset_password';
const secret=challengeSecret||jwtSecret;
export const adminCodeHash=(id:string,purpose:Purpose,code:string)=>createHmac('sha256',secret).update(`guild-admin:${id}:${purpose}:${code}`).digest('hex');
const rateKey=(value:string)=>createHash('sha256').update(value).digest('hex');
export async function adminRateLimit(request:FastifyRequest,action:string,max:number,seconds:number){
  const key=`admin:rate:${action}:${rateKey(request.ip)}`;const count=await redis.incr(key);if(count===1)await redis.expire(key,seconds);return count>max;
}
export async function sendAdminCode(id:string,purpose:Purpose){
  const client=await pool.connect();try{
    await client.query('BEGIN');await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[id]);
    const recent=await client.query("SELECT 1 FROM admin_challenges WHERE user_id=$1 AND purpose=$2 AND created_at>now()-interval '60 seconds' LIMIT 1",[id,purpose]);
    if(recent.rowCount){await client.query('ROLLBACK');return false;}
    const code=String(randomInt(0,1000000)).padStart(6,'0');
    const created=await client.query("INSERT INTO admin_challenges(user_id,purpose,code_hash,expires_at) VALUES($1,$2,$3,now()+interval '5 minutes') RETURNING id",[id,purpose,adminCodeHash(id,purpose,code)]);
    await mailer.send(GUILD_MASTER_EMAIL,purpose==='bootstrap'?'Verify your Guild Master account':purpose==='reset_password'?'Reset your Guild Master password':'Guild Master login code',
      `Your Guild Master code is ${code}. It expires in 5 minutes. Never share it. Ignore this message if you did not request it.`,
      `<h1>Guild Master</h1><p>Your code is <strong>${code}</strong>.</p><p>It expires in 5 minutes. Never share it. Ignore this message if you did not request it.</p>`);
    await client.query('UPDATE admin_challenges SET consumed_at=now() WHERE user_id=$1 AND purpose=$2 AND id<>$3 AND consumed_at IS NULL',[id,purpose,created.rows[0].id]);
    await client.query('COMMIT');return true;
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
export async function consumeAdminCode(client:PoolClient,id:string,purpose:Purpose,code:string){
  const result=await client.query("SELECT id,code_hash,expires_at,attempts FROM admin_challenges WHERE user_id=$1 AND purpose=$2 AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1 FOR UPDATE",[id,purpose]);
  const row=result.rows[0];if(!row||row.attempts>=5)return false;
  if(new Date(row.expires_at).getTime()<=Date.now())return false;
  const actual=Buffer.from(adminCodeHash(id,purpose,code),'hex'),expected=Buffer.from(row.code_hash,'hex');
  if(actual.length!==expected.length||!timingSafeEqual(actual,expected)){
    await client.query('UPDATE admin_challenges SET attempts=attempts+1 WHERE id=$1',[row.id]);return false;
  }
  await client.query('UPDATE admin_challenges SET consumed_at=now() WHERE id=$1',[row.id]);return true;
}
export async function guildMaster(app:FastifyInstance,request:FastifyRequest,reply:FastifyReply){
  const account=await session(app,request);if(!account){reply.code(401).send({error:{code:'UNAUTHORIZED'}});return null;}
  const found=await pool.query("SELECT id FROM users WHERE id=$1 AND lower(email)=$2 AND role='super_admin' AND email_verified_at IS NOT NULL AND banned_at IS NULL AND (suspended_until IS NULL OR suspended_until<=now())",[account.id,GUILD_MASTER_EMAIL]);
  if(!found.rowCount){reply.code(403).send({error:{code:'ADMIN_REQUIRED'}});return null;}
  return account;
}
