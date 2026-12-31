import assert from 'node:assert/strict';
import { test } from 'node:test';

const base=process.env.TEST_API_BASE;
const mailbox=process.env.TEST_MAILPIT_BASE;
const adminEmail='guild3935@gmail.com';
const adminPassword=process.env.TEST_GUILD_MASTER_PASSWORD;
const startsAt=new Date(Date.now()+3600000).toISOString();
const registrationDeadline=new Date(Date.now()+1800000).toISOString();
const config={title:'Guild test cup',gameId:'tankwars',startsAt,registrationDeadline,
  rules:{maxEntrants:2,format:'single_elimination'}};

async function api(path,{token,method='GET',body}={}){
  const response=await fetch(base+'/api'+path,{method,headers:{
    ...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{}),
  },body:body?JSON.stringify(body):undefined});
  return {status:response.status,data:await response.json()};
}

async function login(key,passwordKey=key){
  const result=await api('/auth/login',{method:'POST',body:{
    email:process.env[`TEST_${key}_EMAIL`],password:process.env[`TEST_${passwordKey}_PASSWORD`],
  }});
  assert.equal(result.status,200);
  return result.data;
}

async function adminLogin(){
  async function code(){
    const message=await fetch(mailbox+'/view/latest.txt?query='+encodeURIComponent('to:'+adminEmail));
    return message.ok?(await message.text()).match(/\b\d{6}\b/)?.[0]:null;
  }
  const previous=await code();
  assert.ok(previous);
  assert.equal((await api('/admin/auth/verify-email',{method:'POST',body:{email:adminEmail,code:previous}})).status,200);
  assert.equal((await api('/admin/auth/login',{method:'POST',body:{email:adminEmail,password:adminPassword}})).status,202);
  const current=await code();
  assert.ok(current&&current!==previous);
  const result=await api('/admin/auth/confirm',{method:'POST',body:{email:adminEmail,code:current}});
  assert.equal(result.status,200);
  return result.data.token;
}

test('tournament registration enforces scope, consent, capacity, deadlines and organizer rights', {
  skip:!base||!mailbox||!adminPassword||!process.env.TEST_PROFILE_EMAIL,
},async()=>{
  const [first,second,third,admin]=await Promise.all([login('PROFILE'),login('SECOND'),login('COLLEGE_REP'),adminLogin()]);
  const send=(user,path,body,method='POST')=>api(path,{token:user.token,method,body});
  const friend=await send(first,'/friends/requests',{userId:second.user.id});
  assert.equal(friend.status,201);
  assert.ok([200,201].includes((await send(second,`/friends/requests/${friend.data.id}/accept`,{})).status));
  const group=await send(first,'/conversations/groups',{name:'Guild test group',memberIds:[second.user.id]});
  assert.equal(group.status,201);
  const groupInput={...config,scope:'group',conversationId:group.data.id,teamSize:2};
  assert.equal((await send(second,'/tournaments',groupInput)).status,403);
  assert.equal((await send(first,'/tournaments',{...config,scope:'college'})).status,400);
  const teamCup=await send(first,'/tournaments',groupInput);
  assert.equal(teamCup.status,201);
  const groupPath='/tournaments/'+teamCup.data.id;
  assert.equal((await api(groupPath,{token:third.token})).status,404);
  assert.equal((await send(second,groupPath,{status:'cancelled'},'PATCH')).status,403);
  assert.equal((await send(first,groupPath+'/teams',{name:'Wrong scope',memberIds:[third.user.id]})).status,403);
  const team=await send(first,groupPath+'/teams',{name:'Copper',memberIds:[second.user.id]});
  assert.equal(team.status,201);
  assert.equal((await api(groupPath,{token:second.token})).data.registered,false);
  assert.equal((await send(second,groupPath+'/join',{})).status,400);
  const joins=await Promise.all([send(second,groupPath+'/join',{teamId:team.data.id}),send(second,groupPath+'/join',{teamId:team.data.id})]);
  assert.ok(joins.every(result=>result.status===200));
  const teamDetail=(await api(groupPath,{token:first.token})).data;
  assert.equal(teamDetail.participants,2);
  assert.equal(teamDetail.teams,1);

  const hidden=await send(first,'/tournaments',{...config,title:'Private cup',scope:'private',inviteeIds:[second.user.id]});
  assert.equal(hidden.status,201);
  const hiddenPath='/tournaments/'+hidden.data.id;
  assert.equal((await api(hiddenPath,{token:third.token})).status,404);
  assert.equal((await send(second,hiddenPath+'/join',{})).status,200);
  assert.equal((await send(first,hiddenPath,{status:'cancelled'},'PATCH')).status,200);
  assert.equal((await send(first,hiddenPath+'/join',{})).status,409);
  assert.equal((await send(first,'/tournaments',{...config,scope:'private',registrationDeadline:new Date(Date.now()-1000).toISOString()})).status,400);

  const branch=await send({token:admin},'/admin/tournaments',{
    ...config,scope:'branch',branch:'it',reason:'Verified branch scope integration test',
  });
  assert.equal(branch.status,201);
  const branchPath='/tournaments/'+branch.data.id;
  assert.equal((await api(branchPath,{token:first.token})).data.status,'scheduled');
  assert.equal((await send({token:admin},'/admin'+branchPath,{status:'open',confirm:'UPDATE',reason:'Open verified branch tournament'},'PATCH')).status,200);
  assert.equal((await send(first,branchPath+'/join',{})).status,200);
  const remaining=await Promise.all([send(second,branchPath+'/join',{}),send(third,branchPath+'/join',{})]);
  assert.deepEqual(remaining.map(result=>result.status).sort(),[200,409]);
});
