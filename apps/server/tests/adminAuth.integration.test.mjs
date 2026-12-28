import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import Fastify from 'fastify';
import jwt from '@fastify/jwt';
import {pool,redis} from '../dist/db/clients.js';

const base=process.env.TEST_API_BASE??'http://server:3000';
test('student sessions cannot enter admin routes and Gmail cannot enroll as student',async()=>{
  const app=Fastify();await app.register(jwt,{secret:process.env.JWT_SECRET??'development-only-change-me'});
  const id=randomUUID(),sessionId=randomUUID(),suffix=id.slice(0,8);
  try{
    const anonymous=await fetch(`${base}/api/admin/me`);assert.equal(anonymous.status,401);
    const signup=await fetch(`${base}/api/auth/register`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'ordinary.user@gmail.com',password:'Long-enough-test-password'})});assert.equal(signup.status,400);
    await pool.query(`INSERT INTO users(id,username,name,visible_name,avatar_url,email,branch,admission_year,email_verified_at)
      VALUES($1,$2,'Admin Gate Test',$3,'',$4,'it',2025,now())`,[id,`admin_gate_${suffix}`,`AdminGate${suffix}`,`admin-gate-${suffix}@example.invalid`]);
    await pool.query("INSERT INTO user_sessions(id,user_id,family_id,refresh_token_hash,expires_at) VALUES($1,$2,$3,'test',now()+interval '1 hour')",[sessionId,id,randomUUID()]);
    const auditClient=await pool.connect();
    try{
      await auditClient.query('BEGIN');
      const audit=await auditClient.query("INSERT INTO admin_audit(actor_id,action,target_type,target_id,reason) VALUES($1,'password_reset','user',$2,'Verified mailbox recovery test') RETURNING id",[id,id]);
      assert.equal(audit.rowCount,1);
    }finally{await auditClient.query('ROLLBACK');auditClient.release();}
    const token=app.jwt.sign({id,jti:sessionId});
    const denied=await fetch(`${base}/api/admin/me`,{headers:{authorization:`Bearer ${token}`}});assert.equal(denied.status,403);
    const guarded=[
      ['GET','/overview'],['GET','/reports'],['GET','/users'],['GET','/settings'],['GET','/audit'],
      ['GET','/games'],['GET','/rooms'],['GET','/matches'],['GET','/leaderboards'],
      ['GET','/communities'],['GET','/tournaments'],
      ['POST',`/users/${id}/action`],['PATCH','/settings/registration_open'],
      ['PATCH','/games/slither'],['POST','/communities'],['POST','/tournaments'],
      ['POST',`/posts/${id}/reveal-author`],['POST',`/matches/${id}/exclusion`]
    ];
    for(const [method,path] of guarded){
      const response=await fetch(`${base}/api/admin${path}`,{method,headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},...(method==='GET'?{}:{body:'{}'})});
      assert.equal(response.status,403,`${method} ${path} must reject ordinary students`);
    }
    const wrongLogin=await fetch(`${base}/api/admin/auth/login`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'ordinary.user@gmail.com',password:'not-the-password'})});assert.equal(wrongLogin.status,401);
    const wrongResend=await fetch(`${base}/api/admin/auth/verify-email/resend`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'ordinary.user@gmail.com',password:'not-the-password'})});assert.equal(wrongResend.status,401);
    const wrongReset=await fetch(`${base}/api/admin/auth/password-reset/complete`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'ordinary.user@gmail.com',code:'123456',password:'test-password-with-length'})});assert.equal(wrongReset.status,400);
  }finally{await pool.query('DELETE FROM users WHERE id=$1',[id]);await app.close();await pool.end();redis.disconnect();}
});
