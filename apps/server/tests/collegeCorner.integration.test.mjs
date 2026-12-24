import test from 'node:test';
import assert from 'node:assert/strict';

const base=process.env.TEST_API_BASE??'http://localhost:8080';
const first={email:process.env.TEST_PROFILE_EMAIL,password:process.env.TEST_PROFILE_PASSWORD};
const second={email:process.env.TEST_SECOND_EMAIL,password:process.env.TEST_SECOND_PASSWORD};
const representative={email:process.env.TEST_COLLEGE_REP_EMAIL,password:process.env.TEST_COLLEGE_REP_PASSWORD};
if(!first.email||!first.password||!second.email||!second.password)throw Error('College Corner test accounts missing');
async function call(path,method='GET',body,token){const response=await fetch(`${base}/api${path}`,{method,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,data:await response.json()};}
async function login(account){const result=await call('/auth/login','POST',account);assert.equal(result.status,200);return result.data;}

test('College Corner concerns, anonymity, support and representative permissions', {timeout:60000},async()=>{
  const a=await login(first),b=await login(second);
  assert.equal((await call('/college-corner')).status,401);
  assert.equal((await call('/college-corner','POST',{body:'Test',type:'invalid'},a.token)).status,400);
  const marker=`Corner ${Date.now()}`;
  const anonymous=await call('/college-corner','POST',{body:`${marker} improve library hours`,type:'suggestion',anonymous:true},a.token);assert.equal(anonymous.status,201);assert.equal(anonymous.data.authorId,null);assert.equal(anonymous.data.authorName,null);
  const question=await call('/college-corner','POST',{body:`${marker} bus schedules`,type:'question',anonymous:false},b.token);assert.equal(question.status,201);
  const id=anonymous.data.id;
  const seen=await call(`/college-corner/${id}`,'GET',undefined,b.token);assert.equal(seen.status,200);assert.equal(seen.data.viewerIsAuthor,false);assert.equal(JSON.stringify(seen.data).includes(a.user.id),false);
  assert.equal((await call('/college-corner?sort=recent&limit=1','GET',undefined,a.token)).data.nextCursor!==null,true);
  const page=await call('/college-corner?sort=recent&limit=1','GET',undefined,a.token);
  const next=await call(`/college-corner?sort=recent&limit=1&cursor=${encodeURIComponent(page.data.nextCursor)}`,'GET',undefined,a.token);assert.notEqual(page.data.items[0].id,next.data.items[0].id);
  assert.ok((await call('/college-corner?type=suggestion','GET',undefined,b.token)).data.items.some(item=>item.id===id));
  assert.ok((await call('/college-corner?status=open','GET',undefined,b.token)).data.items.some(item=>item.id===id));
  assert.equal((await call(`/posts/${id}/vote`,'PUT',{value:1},b.token)).status,200);
  assert.ok((await call('/college-corner?sort=supported','GET',undefined,b.token)).data.items.some(item=>item.id===id));
  assert.equal((await call(`/posts/${id}/comments`,'POST',{body:'Please extend the hours'},b.token)).status,201);
  assert.equal((await call(`/posts/${id}/report`,'POST',{reason:'Review concern'},b.token)).status,202);
  assert.equal((await call(`/college-corner/${id}/status`,'PATCH',{status:'under_review'},a.token)).status,403);
  assert.equal((await call(`/college-corner/${id}/responses`,'POST',{body:'Official answer'},a.token)).status,403);
  assert.equal((await call('/posts','GET',undefined,b.token)).data.items.some(item=>item.id===id),false);
  if(representative.email&&representative.password){
    const rep=await login(representative);
    const updated=await call(`/college-corner/${id}/status`,'PATCH',{status:'under_review'},rep.token);assert.equal(updated.status,200);assert.equal(updated.data.status,'under_review');
    const answered=await call(`/college-corner/${id}/responses`,'POST',{body:'The library will review evening hours.'},rep.token);assert.equal(answered.status,201);assert.equal(answered.data.status,'response_received');
    assert.equal(answered.data.officialResponses[0].designation,'official');
    assert.equal((await call(`/college-corner/${id}`,'GET',undefined,b.token)).data.officialResponses[0].body,'The library will review evening hours.');
    assert.equal((await call(`/college-corner/${id}/status`,'PATCH',{status:'resolved'},rep.token)).data.status,'resolved');
  }
  assert.equal((await call(`/college-corner/${id}`,'DELETE',undefined,b.token)).status,403);
  assert.equal((await call(`/college-corner/${id}`,'DELETE',undefined,a.token)).status,200);
  assert.equal((await call(`/college-corner/${question.data.id}`,'DELETE',undefined,b.token)).status,200);
});
