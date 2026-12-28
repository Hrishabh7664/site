import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {test} from 'node:test';
import Fastify from 'fastify';
import jwt from '@fastify/jwt';
import cookie from '@fastify/cookie';
import {pool,redis} from '../dist/db/clients.js';
import {authRoutes,parseCollegeEmail,session} from '../dist/auth.js';
import {profileRoutes} from '../dist/profile.js';
import {communityRoutes} from '../dist/community.js';
import {postRoutes} from '../dist/posts.js';
import {messagingRoutes} from '../dist/messaging.js';
import {adminAuthRoutes} from '../dist/adminAuth.js';
import {realNameFromCollegeEmail} from '../dist/services/studentIdentity.js';

const mailpit='http://mailpit:8025/api/v1';
const suffix=randomBytes(4).toString('hex');
const emails=[`head${suffix}@tsdcem.ac.in`,`campus${suffix}.guide@tsdcem.ac.in`];
const password='campus-head-test-password';

async function codeFor(email){
  for(let attempt=0;attempt<20;attempt++){
    const listing=await (await fetch(`${mailpit}/messages`)).json();
    const message=listing.messages?.find(item=>JSON.stringify(item.To).toLowerCase().includes(email));
    if(message){
      const detail=await (await fetch(`${mailpit}/message/${message.ID}`)).json();
      const code=String(detail.Text??'').match(/\b\d{6}\b/)?.[0];
      if(code)return code;
    }
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw Error('Mailpit verification message was unavailable');
}

test('Campus Head registration, OTP, student access, and academic isolation',async()=>{
  assert.equal(process.env.EMAIL_PROVIDER,'mailpit','Run this test with the Mailpit transport');
  assert.equal(parseCollegeEmail('hrishabh.soni_it_2025@tsdcem.ac.in')?.kind,'student');
  assert.equal(parseCollegeEmail(emails[0])?.kind,'campus_head');
  assert.equal(parseCollegeEmail(emails[1])?.kind,'campus_head');
  for(const rejected of ['guild3935@gmail.com','name@other.example','bad_name@tsdcem.ac.in','a.b.c@tsdcem.ac.in','name_it_2025@tsdcem.ac.in'])
    assert.equal(parseCollegeEmail(rejected),null);
  assert.equal(realNameFromCollegeEmail('faculty'),'Faculty');
  const app=Fastify({logger:false});
  await app.register(cookie);await app.register(jwt,{secret:process.env.JWT_SECRET??'development-only-change-me'});
  authRoutes(app);profileRoutes(app);communityRoutes(app);postRoutes(app);messagingRoutes(app);adminAuthRoutes(app);
  app.get('/api/test-session',async(request,reply)=>await session(app,request)??reply.code(401).send({error:{code:'UNAUTHORIZED'}}));
  await app.ready();
  const ids=[],posts=[];
  try{
    const tokens=[];
    for(const email of emails){
      const signup=await app.inject({method:'POST',url:'/api/auth/register',payload:{email,password}});
      assert.equal(signup.statusCode,202,`registration failed for ${email}`);
      const unverified=await app.inject({method:'POST',url:'/api/auth/login',payload:{email,password}});
      assert.equal(unverified.statusCode,403);
      const found=await pool.query('SELECT id FROM users WHERE email=$1',[email]);ids.push(found.rows[0].id);
      const code=await codeFor(email);
      const verified=await app.inject({method:'POST',url:'/api/auth/verification/confirm',payload:{email,code}});
      assert.equal(verified.statusCode,200,`verification failed for ${email}`);
      tokens.push(verified.json().token);
    }
    assert.notEqual(ids[0],ids[1]);
    const rows=await pool.query('SELECT email,name,first_name,last_name,visible_name,flair,role,branch,admission_year,academic_year,division,latest_sgpa,email_verified_at FROM users WHERE id=ANY($1::uuid[]) ORDER BY email',[ids]);
    assert.equal(rows.rowCount,2);
    for(const row of rows.rows){
      assert.equal(row.role,'student');assert.equal(row.flair,'Campus Head');
      assert.equal(row.branch,null);assert.equal(row.admission_year,null);
      assert.equal(row.academic_year,null);assert.equal(row.division,null);assert.equal(row.latest_sgpa,null);
      assert.ok(row.email_verified_at);assert.match(row.visible_name,/^[A-Z][A-Za-z]+(?:\d{4})?$/);
    }
    assert.notEqual(rows.rows[0].visible_name,rows.rows[1].visible_name);
    const single=rows.rows.find(row=>row.email===emails[0]),dotted=rows.rows.find(row=>row.email===emails[1]);
    assert.equal(single.name,`Head${suffix}`);assert.equal(single.last_name,null);
    assert.equal(dotted.name,`Campus${suffix} Guide`);
    const auth={authorization:`Bearer ${tokens[0]}`};
    const signedIn=await app.inject({method:'POST',url:'/api/auth/login',payload:{email:emails[0],password}});
    assert.equal(signedIn.statusCode,200);
    const me=await app.inject({method:'GET',url:'/api/profile/me',headers:auth});
    assert.equal(me.statusCode,200);assert.equal(me.json().flair,'Campus Head');
    const sessionResult=await app.inject({method:'GET',url:'/api/test-session',headers:auth});
    assert.equal(sessionResult.statusCode,200);assert.equal(sessionResult.json().flair,'Campus Head');
    const arcade=await fetch('http://server:3000/api/rooms?gameId=slither',{headers:auth});
    assert.equal(arcade.status,200);
    const search=await app.inject({method:'GET',url:`/api/profile/search?q=${encodeURIComponent(dotted.visible_name)}`,headers:auth});
    assert.equal(search.statusCode,200);assert.ok(search.json().items.some(row=>row.id===ids[1]));
    assert.equal(JSON.stringify(search.json()).includes(emails[1]),false);
    const publicProfile=await app.inject({method:'GET',url:`/api/profile/${ids[1]}`,headers:auth});
    assert.equal(publicProfile.statusCode,200);assert.equal(publicProfile.json().flair,'Campus Head');
    assert.equal(JSON.stringify(publicProfile.json()).includes(emails[1]),false);
    assert.equal('name' in publicProfile.json(),false);
    const visitorProfile=await app.inject({method:'GET',url:`/api/profile/${ids[1]}`});
    assert.equal(visitorProfile.statusCode,401);
    const academic=await app.inject({method:'GET',url:'/api/communities/branch-it',headers:auth});
    assert.equal(academic.statusCode,403);
    const memberships=await pool.query(`SELECT c.slug,c.type FROM community_memberships m JOIN communities c ON c.id=m.community_id WHERE m.user_id=$1`,[ids[0]]);
    assert.ok(memberships.rows.some(row=>row.slug==='campus'));
    assert.equal(memberships.rows.some(row=>['branch','year','division'].includes(row.type)),false);
    const academicEdit=await app.inject({method:'PATCH',url:'/api/profile/me',headers:auth,payload:{division:'A'}});
    assert.equal(academicEdit.statusCode,403);
    const admin=await app.inject({method:'GET',url:'/api/admin/me',headers:auth});
    assert.equal(admin.statusCode,403);
    const conversations=await app.inject({method:'GET',url:'/api/conversations',headers:auth});
    assert.equal(conversations.statusCode,200);
    const posted=await app.inject({method:'POST',url:'/api/posts',headers:auth,payload:{body:'Campus Head integration test',kind:'text',communitySlug:null,anonymous:false}});
    assert.equal(posted.statusCode,201);posts.push(posted.json().id);
    assert.equal(posted.json().authorFlair,'Campus Head');
    const pin=await app.inject({method:'PUT',url:`/api/posts/${posted.json().id}/pin`,headers:auth,payload:{pinned:true}});
    assert.equal(pin.statusCode,403);
    const studentEmail=`student${suffix}.tester_it_2025@tsdcem.ac.in`;
    const studentSignup=await app.inject({method:'POST',url:'/api/auth/register',payload:{email:studentEmail,password}});
    assert.equal(studentSignup.statusCode,202);
    const student=await pool.query('SELECT id FROM users WHERE email=$1',[studentEmail]);ids.push(student.rows[0].id);
    const studentCode=await codeFor(studentEmail);
    const studentVerified=await app.inject({method:'POST',url:'/api/auth/verification/confirm',payload:{email:studentEmail,code:studentCode}});
    assert.equal(studentVerified.statusCode,200);
    const studentIdentity=await pool.query('SELECT branch,admission_year,flair FROM users WHERE id=$1',[student.rows[0].id]);
    assert.equal(studentIdentity.rows[0].branch,'it');assert.equal(studentIdentity.rows[0].admission_year,2025);
    assert.equal(studentIdentity.rows[0].flair,null);
    const studentGroups=await pool.query('SELECT c.slug FROM community_memberships m JOIN communities c ON c.id=m.community_id WHERE m.user_id=$1',[student.rows[0].id]);
    assert.ok(studentGroups.rows.some(group=>group.slug==='branch-it'));
  }finally{
    if(posts.length)await pool.query('DELETE FROM posts WHERE id=ANY($1::uuid[])',[posts]);
    if(ids.length)await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[ids]);
    await app.close();await pool.end();redis.disconnect();
  }
});
