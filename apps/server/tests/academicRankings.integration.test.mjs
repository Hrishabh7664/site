import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { pool, redis } from '../dist/db/clients.js';

const base=process.env.TEST_API_BASE;
after(async()=>{redis.disconnect();await pool.end();});

async function api(path,token,method='GET',body){
  const response=await fetch(base+'/api'+path,{method,headers:{
    ...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{}),
  },body:body?JSON.stringify(body):undefined});
  return {status:response.status,data:await response.json()};
}

async function login(key){
  const result=await api('/auth/login',null,'POST',{email:process.env[`TEST_${key}_EMAIL`],password:process.env[`TEST_${key}_PASSWORD`]});
  assert.equal(result.status,200);
  return result.data;
}

test('academic publication requires both verified records and revocable student consent', {
  skip:!base||!process.env.TEST_PROFILE_EMAIL,
},async()=>{
  const [owner,classmate]=await Promise.all([login('PROFILE'),login('SECOND')]);
  const record=semester=>`/academic/me/${semester}/consent`;
  const ranks=async(query='',token=classmate.token)=>{
    const result=await api('/leaderboards/academic'+query,token);
    assert.equal(result.status,200);
    return result.data.items;
  };
  assert.equal((await api('/leaderboards/academic',null)).status,401);
  assert.equal((await api('/admin/academic',owner.token)).status,403);
  assert.equal((await api('/admin/academic/import',owner.token,'POST',{csv:'invalid',reason:'Student access must fail'})).status,403);
  const selfReport=await api('/profile/me',owner.token,'PATCH',{latestSgpa:9.22,latestSgpaSemester:4});
  assert.equal(selfReport.status,200);
  let mine=(await api('/academic/me',owner.token)).data.items;
  assert.deepEqual(mine,[{semester:4,sgpa:9.22,status:'pending',rankingConsent:false}]);
  assert.deepEqual(await ranks(),[]);
  const profile=(await api('/profile/'+owner.user.id,classmate.token)).data;
  assert.equal(profile.latestSgpa,null);
  assert.equal(profile.latestSgpaSemester,null);
  assert.equal((await api(record(4),owner.token,'PATCH',{consent:true})).status,200);
  assert.deepEqual(await ranks(),[]);

  const admin=await pool.query("SELECT id FROM users WHERE role='super_admin'");
  assert.equal(admin.rows.length,1);
  await pool.query(`UPDATE academic_records SET status='verified',evidence_reference='Isolated fixture record',reviewed_by=$2,reviewed_at=now()
    WHERE user_id=$1 AND semester=4`,[owner.user.id,admin.rows[0].id]);
  const official=await ranks('?branch=it&semester=4');
  assert.deepEqual(official.map(row=>[row.id,row.sgpa,row.position,row.elite]),[[owner.user.id,9.22,1,true]]);
  assert.ok(!('email' in official[0])&&!('recordReference' in official[0])&&!('name' in official[0]));
  assert.equal((await api('/profile/'+owner.user.id,classmate.token)).data.campusElite,true);
  assert.deepEqual(await ranks('?semester=3'),[]);
  assert.deepEqual(await ranks('?branch=other'),[]);
  assert.equal((await api(record(4),owner.token,'PATCH',{consent:false})).status,200);
  assert.deepEqual(await ranks(),[]);
  assert.equal((await api(record(4),owner.token,'PATCH',{consent:true})).status,200);
  assert.equal((await api('/profile/me',owner.token,'PATCH',{privacyProfile:'private'})).status,200);
  assert.deepEqual(await ranks(),[]);
  assert.equal((await api('/profile/me',owner.token,'PATCH',{privacyProfile:'college'})).status,200);
  await pool.query('INSERT INTO user_blocks(blocker_id,blocked_id) VALUES($1,$2)',[classmate.user.id,owner.user.id]);
  assert.deepEqual(await ranks(),[]);
  assert.equal((await ranks('',owner.token)).length,1);
  await pool.query('DELETE FROM user_blocks WHERE blocker_id=$1 AND blocked_id=$2',[classmate.user.id,owner.user.id]);

  assert.equal((await api('/profile/me',owner.token,'PATCH',{latestSgpa:9.8,latestSgpaSemester:4})).status,200);
  mine=(await api('/academic/me',owner.token)).data.items;
  assert.deepEqual(mine,[{semester:4,sgpa:9.8,status:'pending',rankingConsent:false}]);
  assert.deepEqual(await ranks(),[]);
});
