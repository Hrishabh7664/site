import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {pool} from './db/clients.js';
import {digest,issue,verifyCredentials} from './auth.js';
import {adminRateLimit,consumeAdminCode,GUILD_MASTER_EMAIL,guildMaster,sendAdminCode} from './adminSecurity.js';

const loginInput=z.object({email:z.string().email(),password:z.string().min(1)}).strict();
const codeInput=z.object({email:z.string().email(),code:z.string().regex(/^\d{6}$/)}).strict();
const resetInput=codeInput.extend({password:z.string().min(16).max(256)});
const invalid={error:{code:'INVALID_ADMIN_CREDENTIALS',message:'Invalid credentials or code.'}};
export function adminAuthRoutes(app:FastifyInstance){
  app.post('/api/admin/auth/login',async(request,reply)=>{
    if(await adminRateLimit(request,'login',10,900))return reply.code(429).send({error:{code:'RATE_LIMITED'}});
    const input=loginInput.safeParse(request.body);if(!input.success||input.data.email.toLowerCase()!==GUILD_MASTER_EMAIL)return reply.code(401).send(invalid);
    const found=await pool.query("SELECT id,password_hash,email_verified_at FROM users WHERE lower(email)=$1 AND role='super_admin'",[GUILD_MASTER_EMAIL]);
    const user=found.rows[0];if(!await verifyCredentials(input.data.password,user?.password_hash)||!user?.email_verified_at)return reply.code(401).send(invalid);
    try{if(!await sendAdminCode(user.id,'login'))return reply.code(429).send({error:{code:'CODE_COOLDOWN'}});}
    catch{return reply.code(503).send({error:{code:'EMAIL_DELIVERY_FAILED'}});}
    return reply.code(202).send({codeRequired:true});
  });
  app.post('/api/admin/auth/verify-email',async(request,reply)=>{
    if(await adminRateLimit(request,'bootstrap',10,900))return reply.code(429).send({error:{code:'RATE_LIMITED'}});
    const input=codeInput.safeParse(request.body);if(!input.success||input.data.email.toLowerCase()!==GUILD_MASTER_EMAIL)return reply.code(400).send(invalid);
    const client=await pool.connect();try{
      await client.query('BEGIN');const found=await client.query("SELECT id,email_verified_at FROM users WHERE lower(email)=$1 AND role='super_admin' FOR UPDATE",[GUILD_MASTER_EMAIL]);const user=found.rows[0];
      if(!user||user.email_verified_at||!await consumeAdminCode(client,user.id,'bootstrap',input.data.code)){await client.query('COMMIT');return reply.code(400).send(invalid);}
      await client.query('UPDATE users SET email_verified_at=now() WHERE id=$1',[user.id]);
      await client.query("INSERT INTO admin_audit(actor_id,action,target_type,target_id,reason) VALUES($1,'verify_email','user',$2,'Guild Master mailbox ownership confirmed')",[user.id,user.id]);
      await client.query('COMMIT');return {verified:true};
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  });
  app.post('/api/admin/auth/verify-email/resend',async(request,reply)=>{
    if(await adminRateLimit(request,'bootstrap-resend',10,900))return reply.code(429).send({error:{code:'RATE_LIMITED'}});
    const input=loginInput.safeParse(request.body);
    if(!input.success||input.data.email.toLowerCase()!==GUILD_MASTER_EMAIL)return reply.code(401).send(invalid);
    const found=await pool.query("SELECT id,password_hash,email_verified_at FROM users WHERE lower(email)=$1 AND role='super_admin'",[GUILD_MASTER_EMAIL]);
    const user=found.rows[0];
    if(!user||user.email_verified_at||!await verifyCredentials(input.data.password,user.password_hash))return reply.code(401).send(invalid);
    try{if(!await sendAdminCode(user.id,'bootstrap'))return reply.code(429).send({error:{code:'CODE_COOLDOWN'}});}
    catch{return reply.code(503).send({error:{code:'EMAIL_DELIVERY_FAILED'}});}
    return reply.code(202).send({codeRequired:true});
  });
  app.post('/api/admin/auth/password-reset/request',async(request,reply)=>{
    if(await adminRateLimit(request,'reset-request',5,900))return reply.code(429).send({error:{code:'RATE_LIMITED'}});
    const input=z.object({email:z.string().email()}).strict().safeParse(request.body);
    if(!input.success||input.data.email.toLowerCase()!==GUILD_MASTER_EMAIL)return reply.code(202).send({ok:true});
    const found=await pool.query("SELECT id FROM users WHERE lower(email)=$1 AND role='super_admin' AND email_verified_at IS NOT NULL",[GUILD_MASTER_EMAIL]);
    if(!found.rowCount)return reply.code(202).send({ok:true});
    try{if(!await sendAdminCode(found.rows[0].id,'reset_password'))return reply.code(429).send({error:{code:'CODE_COOLDOWN'}});}
    catch{return reply.code(503).send({error:{code:'EMAIL_DELIVERY_FAILED'}});}
    return reply.code(202).send({ok:true});
  });
  app.post('/api/admin/auth/password-reset/complete',async(request,reply)=>{
    if(await adminRateLimit(request,'reset-complete',20,900))return reply.code(429).send({error:{code:'RATE_LIMITED'}});
    const input=resetInput.safeParse(request.body);
    if(!input.success||input.data.email.toLowerCase()!==GUILD_MASTER_EMAIL)return reply.code(400).send(invalid);
    const client=await pool.connect();try{
      await client.query('BEGIN');
      const found=await client.query("SELECT id FROM users WHERE lower(email)=$1 AND role='super_admin' AND email_verified_at IS NOT NULL FOR UPDATE",[GUILD_MASTER_EMAIL]);
      const id=found.rows[0]?.id;
      if(!id||!await consumeAdminCode(client,id,'reset_password',input.data.code)){await client.query('COMMIT');return reply.code(400).send(invalid);}
      await client.query('UPDATE users SET password_hash=$2 WHERE id=$1',[id,await digest(input.data.password)]);
      await client.query('UPDATE user_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',[id]);
      await client.query("INSERT INTO admin_audit(actor_id,action,target_type,target_id,reason) VALUES($1,'password_reset','user',$2,'Verified Guild Master mailbox recovery')",[id,id]);
      await client.query('COMMIT');return {ok:true};
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  });
  app.post('/api/admin/auth/confirm',async(request,reply)=>{
    if(await adminRateLimit(request,'confirm',20,900))return reply.code(429).send({error:{code:'RATE_LIMITED'}});
    const input=codeInput.safeParse(request.body);if(!input.success||input.data.email.toLowerCase()!==GUILD_MASTER_EMAIL)return reply.code(400).send(invalid);
    const client=await pool.connect();let id:string;try{
      await client.query('BEGIN');const found=await client.query("SELECT id FROM users WHERE lower(email)=$1 AND role='super_admin' AND email_verified_at IS NOT NULL AND banned_at IS NULL FOR UPDATE",[GUILD_MASTER_EMAIL]);id=found.rows[0]?.id;
      if(!id||!await consumeAdminCode(client,id,'login',input.data.code)){await client.query('COMMIT');return reply.code(400).send(invalid);}
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    const found=await pool.query('SELECT id,username,name,visible_name AS "visibleName",avatar_url AS "avatarUrl",flair FROM users WHERE id=$1',[id!]);
    return issue(app,reply,found.rows[0]);
  });
  app.get('/api/admin/me',async(request,reply)=>{const account=await guildMaster(app,request,reply);return account?{id:account.id,name:'Guild Master',flair:'Guild Master'}:reply;});
}
