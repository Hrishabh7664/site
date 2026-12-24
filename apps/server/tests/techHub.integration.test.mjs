import test from 'node:test';
import assert from 'node:assert/strict';

const base=process.env.TEST_API_BASE??'http://localhost:8080';
const first={email:process.env.TEST_TECH_EMAIL_A,password:process.env.TEST_TECH_PASSWORD};
const second={email:process.env.TEST_TECH_EMAIL_B,password:process.env.TEST_TECH_PASSWORD};
const leader={email:process.env.TEST_TECH_ADMIN_EMAIL,password:process.env.TEST_TECH_PASSWORD};
if(!first.email||!second.email||!first.password)throw Error('Tech Hub test accounts missing');
async function call(path,method='GET',body,token){const response=await fetch(`${base}/api${path}`,{method,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,data:await response.json()};}
async function login(account){const result=await call('/auth/login','POST',account);assert.equal(result.status,200);return result.data;}
async function join(token){const response=await call('/communities/tech-hub/join','POST',{},token);assert.ok([201,409].includes(response.status));}

test('Tech Hub formats, membership, GitHub links and scoped club administration', {timeout:60000},async()=>{
  const a=await login(first),b=await login(second);
  assert.equal((await call('/tech-hub')).status,401);
  assert.equal((await call('/communities/tech-hub','GET',undefined,a.token)).status,200);
  const project={body:`Project ${Date.now()}`,category:'software',format:'project',githubUrl:'https://github.com/example/campus-project'};
  assert.equal((await call('/tech-hub','POST',project,a.token)).status,403);
  await join(a.token);await join(b.token);
  assert.equal((await call('/tech-hub','POST',{...project,githubUrl:'https://github.com.evil.test/repo'},a.token)).status,400);
  assert.equal((await call('/tech-hub','POST',{body:'Not allowed',category:'ai',format:'announcement'},a.token)).status,403);
  const created=await call('/tech-hub','POST',project,a.token);assert.equal(created.status,201);assert.equal(created.data.githubUrl,project.githubUrl);
  const team=await call('/tech-hub','POST',{body:'Looking for teammates',category:'robotics',format:'team',teamSize:4},a.token);assert.equal(team.status,201);
  assert.equal((await call('/tech-hub','POST',{body:'Missing team size',category:'robotics',format:'team'},a.token)).status,400);
  assert.equal((await call('/tech-hub?format=project','GET',undefined,b.token)).data.items.some(item=>item.id===created.data.id),true);
  const page=await call('/tech-hub?limit=1','GET',undefined,b.token);assert.ok(page.data.nextCursor);
  const next=await call(`/tech-hub?limit=1&cursor=${encodeURIComponent(page.data.nextCursor)}`,'GET',undefined,b.token);assert.notEqual(page.data.items[0].id,next.data.items[0].id);
  assert.equal((await call(`/tech-hub/${created.data.id}`,'GET',undefined,b.token)).status,200);
  assert.equal((await call(`/tech-hub/${created.data.id}`,'PATCH',project,b.token)).status,403);
  assert.equal((await call(`/posts/${created.data.id}/vote`,'PUT',{value:1},b.token)).status,200);
  assert.equal((await call(`/posts/${created.data.id}/comments`,'POST',{body:'Nice work'},b.token)).status,201);
  assert.equal((await call('/posts?community=tech-hub','GET',undefined,b.token)).data.items.some(item=>item.id===created.data.id),false);
  if(leader.email){
    const admin=await login(leader);await join(admin.token);
    const announcement=await call('/tech-hub','POST',{body:'Club meeting',category:'open_source',format:'announcement'},admin.token);assert.equal(announcement.status,201);
    const event=await call('/tech-hub','POST',{body:'Hack night',category:'hackathons',format:'event',eventAt:new Date(Date.now()+86400000).toISOString()},admin.token);assert.equal(event.status,201);
    assert.equal((await call('/communities/tech-hub','PATCH',{description:'Student-led engineering and projects'},admin.token)).status,200);
    assert.equal((await call(`/communities/tech-hub/members/${b.user.id}`,'PATCH',{role:'moderator'},admin.token)).status,200);
    assert.equal((await call(`/communities/tech-hub/members/${b.user.id}`,'DELETE',undefined,admin.token)).status,200);
    assert.equal((await call(`/posts/${created.data.id}/comments`,'POST',{body:'No membership'},b.token)).status,403);
    await join(b.token);
    assert.equal((await call('/college-corner/00000000-0000-4000-8000-000000000000/status','PATCH',{status:'resolved'},admin.token)).status,403);
    assert.equal((await call(`/tech-hub/${event.data.id}`,'DELETE',undefined,admin.token)).status,200);
    assert.equal((await call(`/tech-hub/${announcement.data.id}`,'DELETE',undefined,admin.token)).status,200);
  }
  assert.equal((await call(`/tech-hub/${created.data.id}`,'DELETE',undefined,b.token)).status,403);
  assert.equal((await call(`/tech-hub/${created.data.id}`,'DELETE',undefined,a.token)).status,200);
  assert.equal((await call(`/tech-hub/${team.data.id}`,'DELETE',undefined,a.token)).status,200);
});
