import test from 'node:test';
import assert from 'node:assert/strict';

const api=process.env.TEST_API_BASE??'http://localhost:8080';
const mailpit=process.env.TEST_MAILPIT_BASE??'http://localhost:8025';
const domain=process.env.TEST_COLLEGE_DOMAIN;
if(!domain)throw Error('TEST_COLLEGE_DOMAIN is required');
async function call(path,method='GET',body,token){const response=await fetch(`${api}/api${path}`,{method,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,data:await response.json()};}
async function create(label){
  const email=`test.graph${Date.now()}${label.toLowerCase()}_it_2025@${domain}`,password='Graph-Test-2026!';
  const registered=await call('/auth/register','POST',{email,password,name:`Graph ${label}`,visibleName:`Graph${label}${Date.now().toString().slice(-5)}`});assert.equal(registered.status,202);
  const message=await fetch(`${mailpit}/view/latest.txt?query=${encodeURIComponent(`to:${email}`)}`);assert.equal(message.status,200);
  const code=/\b\d{8}\b/.exec(await message.text())?.[0];assert.ok(code);
  const verified=await call('/auth/verification/confirm','POST',{email,code});assert.equal(verified.status,200);
  return {id:verified.data.user.id,token:verified.data.token,visibleName:verified.data.user.visibleName};
}

test('friend requests, privacy, mutual friends, blocks and reports', {timeout:60000},async()=>{
  const a=await create('A'),b=await create('B'),c=await create('C');
  assert.equal((await call('/friends','GET')).status,401);
  assert.equal((await call('/friends/requests','POST',{userId:a.id},a.token)).status,400);
  const request=await call('/friends/requests','POST',{userId:b.id},a.token);assert.equal(request.status,201);
  assert.equal((await call('/friends/requests','POST',{userId:a.id},b.token)).status,409);
  assert.equal((await call(`/friends/requests/${request.data.id}/accept`,'POST',{},c.token)).status,403);
  assert.equal((await call(`/friends/requests/${request.data.id}/accept`,'POST',{},b.token)).status,200);
  assert.equal((await call(`/friends/status/${b.id}`,'GET',undefined,a.token)).data.status,'friends');
  assert.ok((await call('/friends','GET',undefined,a.token)).data.items.some(item=>item.id===b.id));
  assert.equal((await call('/profile/me','PATCH',{privacyProfile:'friends'},b.token)).status,200);
  assert.equal((await call(`/profile/${b.id}`,'GET',undefined,a.token)).status,200);
  assert.equal((await call(`/profile/${b.id}`,'GET',undefined,c.token)).status,403);
  const aSearch=await call(`/profile/search?q=${encodeURIComponent(b.visibleName)}`,'GET',undefined,a.token);
  const cSearch=await call(`/profile/search?q=${encodeURIComponent(b.visibleName)}`,'GET',undefined,c.token);
  assert.ok(aSearch.data.items.some(item=>item.id===b.id));assert.ok(!cSearch.data.items.some(item=>item.id===b.id));
  const bc=await call('/friends/requests','POST',{userId:c.id},b.token);assert.equal(bc.status,201);
  assert.equal((await call(`/friends/requests/${bc.data.id}/accept`,'POST',{},c.token)).status,200);
  assert.equal((await call(`/friends/status/${c.id}`,'GET',undefined,a.token)).data.mutualCount,1);
  const bPost=await call('/posts','POST',{body:'Graph blocked post',kind:'text',anonymous:true},b.token);assert.equal(bPost.status,201);
  assert.equal((await call(`/posts/${bPost.data.id}`,'GET',undefined,a.token)).status,200);
  assert.equal((await call('/blocks','POST',{userId:b.id},a.token)).status,200);
  assert.equal((await call(`/friends/status/${b.id}`,'GET',undefined,a.token)).data.status,'blocked');
  assert.equal((await call(`/friends/status/${a.id}`,'GET',undefined,b.token)).data.status,'unavailable');
  assert.equal((await call(`/profile/${b.id}`,'GET',undefined,a.token)).status,403);
  assert.equal((await call(`/posts/${bPost.data.id}`,'GET',undefined,a.token)).status,403);
  assert.ok(!(await call('/posts','GET',undefined,a.token)).data.items.some(post=>post.id===bPost.data.id));
  assert.equal((await call('/friends/requests','POST',{userId:a.id},b.token)).status,403);
  assert.equal((await call(`/blocks/${b.id}`,'DELETE',undefined,a.token)).status,200);
  assert.equal((await call(`/friends/status/${b.id}`,'GET',undefined,a.token)).data.status,'none');
  const ac=await call('/friends/requests','POST',{userId:c.id},a.token);assert.equal(ac.status,201);
  assert.equal((await call(`/friends/requests/${ac.data.id}/reject`,'POST',{},c.token)).status,200);
  const ca=await call('/friends/requests','POST',{userId:a.id},c.token);assert.equal(ca.status,201);
  assert.equal((await call(`/friends/requests/${ca.data.id}/cancel`,'POST',{},c.token)).status,200);
  assert.equal((await call(`/users/${b.id}/report`,'POST',{reason:'Test report reason'},a.token)).status,202);
});
