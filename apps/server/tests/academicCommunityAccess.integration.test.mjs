import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {after,test} from 'node:test';
import Fastify from 'fastify';
import jwt from '@fastify/jwt';
import {pool,redis} from '../dist/db/clients.js';

const base=process.env.TEST_API_BASE??'http://server:3000';
async function call(path,token,method='GET',body){const response=await fetch(`${base}/api${path}`,{method,headers:{...(token?{Authorization:`Bearer ${token}`}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});return {status:response.status,data:await response.json()};}

after(async()=>{redis.disconnect();await pool.end();});

test('nonmembers cannot join, read or post in academic communities', {skip:!process.env.TEST_ACADEMIC_ACCESS},async()=>{
  const app=Fastify();await app.register(jwt,{secret:process.env.JWT_SECRET??'development-only-change-me'});
  const suffix=randomUUID().replaceAll('-','').slice(0,12),ids=[randomUUID(),randomUUID()],sessions=[randomUUID(),randomUUID()];
  let postId;
  try{
    for(let i=0;i<2;i++){
      await pool.query(`INSERT INTO users(id,username,visible_name,avatar_url,email,branch,admission_year,email_verified_at,division)
        VALUES($1,$2,$3,'',$4,$5,2025,now(),$6)`,[ids[i],`academic_test_${suffix}_${i}`,`AcademicTest${suffix}${i}`,`test${suffix}${i}@example.invalid`,i===0?'it':'ce',i===0?'A':'B']);
      await pool.query("INSERT INTO user_sessions(id,user_id,family_id,refresh_token_hash,expires_at) VALUES($1,$2,$3,'test',now()+interval '1 hour')",[sessions[i],ids[i],randomUUID()]);
    }
    const [allowed,outsider]=ids.map((id,i)=>app.jwt.sign({id,jti:sessions[i]}));
    const detail=await call('/communities/branch-it',allowed);assert.equal(detail.status,200);assert.equal(detail.data.visibility,'private');
    assert.equal((await call('/communities/branch-it',outsider)).status,403);
    assert.equal((await call('/communities/branch-it/join',outsider,'POST',{})).status,403);
    assert.equal((await call('/posts?community=branch-it',outsider)).status,403);
    assert.equal((await call('/posts',outsider,'POST',{body:'Unauthorized',kind:'text',communitySlug:'branch-it',anonymous:false})).status,403);
    const created=await call('/posts',allowed,'POST',{body:'Academic access check',kind:'text',communitySlug:'branch-it',anonymous:false});assert.equal(created.status,201);postId=created.data.id;
    assert.equal((await call(`/posts/${postId}`,outsider)).status,403);
  }finally{
    if(postId)await pool.query('DELETE FROM posts WHERE id=$1',[postId]);
    await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[ids]);
    await app.close();
  }
});
