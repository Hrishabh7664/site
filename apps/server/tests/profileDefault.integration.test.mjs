import test from 'node:test';
import assert from 'node:assert/strict';

const base=process.env.TEST_API_BASE??'http://localhost:8080';
const mailpit=process.env.TEST_MAILPIT_BASE??'http://localhost:8025';
const domain=process.env.TEST_COLLEGE_DOMAIN;
if(!domain)throw Error('TEST_COLLEGE_DOMAIN is required');
async function call(path,method='GET',body,token){const response=await fetch(`${base}/api${path}`,{method,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,data:await response.json()};}
async function register(label){const email=`test.default${Date.now()}${label}_it_2025@${domain}`,password='Profile-Default-2026!';const result=await call('/auth/register','POST',{email,password});assert.equal(result.status,202,JSON.stringify(result.data));return {email,password};}
async function verify(account){const mail=await fetch(`${mailpit}/view/latest.txt?query=${encodeURIComponent(`to:${account.email}`)}`);assert.equal(mail.status,200);const code=/\b\d{6}\b/.exec(await mail.text())?.[0];assert.ok(code);const result=await call('/auth/verification/confirm','POST',{email:account.email,code});assert.equal(result.status,200);return {...account,id:result.data.user.id,token:result.data.token,visibleName:result.data.user.visibleName};}
async function search(token,name){const result=await call(`/profile/search?q=${encodeURIComponent(name)}`,'GET',undefined,token);assert.equal(result.status,200);return result.data.items;}

test('new verified profiles are college-visible by default and preserve privacy controls',{timeout:60000},async()=>{
  const pendingA=await register('a'),pendingB=await register('b');
  assert.equal((await call('/auth/login','POST',{email:pendingA.email,password:pendingA.password})).status,403);
  assert.equal((await call('/profile/search?q=Student')).status,401);
  const a=await verify(pendingA);
  const b=await verify(pendingB);
  assert.equal((await call('/profile/me/export')).status,401);
  const exported=await call('/profile/me/export','GET',undefined,a.token);
  assert.equal(exported.status,200);
  assert.equal(exported.data.profile.email,a.email);
  assert.equal('password_hash' in exported.data.profile,false);
  assert.equal((await call('/profile/me/export?section=posts&userId='+b.id,'GET',undefined,a.token)).status,400);
  const aPost=await call('/posts','POST',{body:'Own anonymous export fixture',anonymous:true},a.token);
  const bPost=await call('/posts','POST',{body:'Other account export fixture',anonymous:true},b.token);
  assert.equal(aPost.status,201);
  assert.equal(bPost.status,201);
  const exportedPosts=await call('/profile/me/export?section=posts','GET',undefined,a.token);
  assert.deepEqual(exportedPosts.data.items.map(item=>item.body),['Own anonymous export fixture']);
  for(const account of [a,b]){const own=await call('/profile/me','GET',undefined,account.token);assert.equal(own.status,200);assert.equal(own.data.privacyProfile,'college');assert.equal(own.data.discoverByName,false);}
  assert.ok((await search(a.token,b.visibleName)).some(item=>item.id===b.id));assert.ok((await search(b.token,a.visibleName)).some(item=>item.id===a.id));
  const publicA=await call(`/profile/${a.id}`,'GET',undefined,b.token);assert.equal(publicA.status,200);
  for(const field of ['email','name','role','password_hash','privacyProfile','emailVerified','legacyApproved'])assert.equal(field in publicA.data,false);
  assert.equal((await call(`/profile/${b.id}`)).status,401);
  assert.equal((await call('/profile/me','PATCH',{privacyProfile:'friends'},b.token)).data.privacyProfile,'friends');
  assert.ok(!(await search(a.token,b.visibleName)).some(item=>item.id===b.id));assert.equal((await call(`/profile/${b.id}`,'GET',undefined,a.token)).status,403);
  const request=await call('/friends/requests','POST',{userId:b.id},a.token);assert.equal(request.status,201);assert.equal((await call(`/friends/requests/${request.data.id}/accept`,'POST',{},b.token)).status,200);
  assert.equal((await call(`/profile/${b.id}`,'GET',undefined,a.token)).status,200);
  assert.equal((await call('/profile/me','PATCH',{privacyProfile:'private'},b.token)).data.privacyProfile,'private');assert.equal((await call(`/profile/${b.id}`,'GET',undefined,a.token)).status,403);
  assert.ok(!(await search(a.token,b.visibleName)).some(item=>item.id===b.id));
  assert.equal((await call('/profile/me','PATCH',{privacyProfile:'college'},b.token)).status,200);
  assert.equal((await call('/blocks','POST',{userId:b.id},a.token)).status,200);
  assert.equal((await call(`/profile/${b.id}`,'GET',undefined,a.token)).status,403);assert.ok(!(await search(a.token,b.visibleName)).some(item=>item.id===b.id));
});
