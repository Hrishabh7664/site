import test from 'node:test';
import assert from 'node:assert/strict';

const base=process.env.TEST_API_BASE??'http://localhost:8080';
const accounts=[{email:process.env.TEST_PROFILE_EMAIL,password:process.env.TEST_PROFILE_PASSWORD},{email:process.env.TEST_SECOND_EMAIL,password:process.env.TEST_SECOND_PASSWORD}];
if(accounts.some(account=>!account.email||!account.password))throw Error('Confession test accounts missing');
async function call(path,method='GET',body,token){const response=await fetch(`${base}/api${path}`,{method,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,data:await response.json()};}
async function login(account){const result=await call('/auth/login','POST',account);assert.equal(result.status,200);return result.data;}

test('anonymous confessions, rankings, comments, reporting and author privacy', {timeout:60000},async()=>{
  const a=await login(accounts[0]),b=await login(accounts[1]);
  assert.equal((await call('/confessions')).status,401);
  assert.equal((await call('/confessions','POST',{body:'Invalid',category:'not-a-category'},a.token)).status,400);
  const marker=`Confession ${Date.now()}`;
  const first=await call('/confessions','POST',{body:`${marker} first`,category:'campus'},a.token);assert.equal(first.status,201);
  const second=await call('/confessions','POST',{body:`${marker} second`,category:'gratitude'},b.token);assert.equal(second.status,201);
  assert.equal(first.data.viewerIsAuthor,true);assert.equal(first.data.authorId,undefined);assert.equal(first.data.userId,undefined);
  const viewed=await call(`/confessions/${first.data.id}`,'GET',undefined,b.token);assert.equal(viewed.status,200);assert.equal(viewed.data.viewerIsAuthor,false);
  assert.equal(JSON.stringify(viewed.data).includes(a.user.id),false);
  const list=await call('/confessions?rank=all&limit=1','GET',undefined,b.token);assert.equal(list.status,200);assert.ok(list.data.nextCursor);
  const next=await call(`/confessions?rank=all&limit=1&cursor=${encodeURIComponent(list.data.nextCursor)}`,'GET',undefined,b.token);assert.equal(next.status,200);assert.notEqual(list.data.items[0].id,next.data.items[0].id);
  assert.ok((await call('/confessions?rank=daily&category=campus','GET',undefined,b.token)).data.items.some(item=>item.id===first.data.id));
  assert.ok((await call('/confessions?rank=weekly','GET',undefined,b.token)).data.items.some(item=>item.id===first.data.id));
  assert.ok((await call('/confessions?rank=trending','GET',undefined,b.token)).data.items.some(item=>item.id===first.data.id));
  const voted=await call(`/posts/${first.data.id}/vote`,'PUT',{value:1},b.token);assert.equal(voted.status,200);
  const top=await call('/confessions/top','GET',undefined,b.token);assert.equal(top.status,200);assert.ok(top.data.item.score>=1);assert.equal(top.data.item.authorId,undefined);
  const comment=await call(`/posts/${first.data.id}/comments`,'POST',{body:'A private reply',anonymous:false},b.token);assert.equal(comment.status,201);
  const shown=await call(`/posts/${first.data.id}/comments`,'GET',undefined,a.token);assert.equal(shown.data.items.find(item=>item.id===comment.data.id).authorId,null);
  assert.equal((await call(`/posts/${first.data.id}/report`,'POST',{reason:'Review confession'},b.token)).status,202);
  assert.equal((await call(`/posts/${first.data.id}/moderation/identity`,'POST',{reason:'Investigate reported confession'},b.token)).status,403);
  assert.equal((await call('/posts','GET',undefined,b.token)).data.items.some(item=>item.id===first.data.id),false);
  assert.equal((await call(`/posts/${first.data.id}`,'DELETE',undefined,b.token)).status,403);
  assert.equal((await call(`/posts/${first.data.id}`,'DELETE',undefined,a.token)).status,200);
  assert.equal((await call(`/confessions/${first.data.id}`,'GET',undefined,b.token)).status,404);
  assert.equal((await call(`/posts/${second.data.id}`,'DELETE',undefined,b.token)).status,200);
});
