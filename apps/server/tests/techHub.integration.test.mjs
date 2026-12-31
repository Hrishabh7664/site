import test from 'node:test';
import assert from 'node:assert/strict';
import {io} from 'socket.io-client';

const base=process.env.TEST_API_BASE??'http://localhost:8080';
const first={email:process.env.TEST_TECH_EMAIL_A,password:process.env.TEST_TECH_PASSWORD};
const second={email:process.env.TEST_TECH_EMAIL_B,password:process.env.TEST_TECH_PASSWORD};
const hasFixtures=Boolean(first.email&&second.email&&first.password);
async function call(path,method='GET',body,token){const response=await fetch(`${base}/api${path}`,{method,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,data:await response.json()};}
async function login(account){const result=await call('/auth/login','POST',account);assert.equal(result.status,200);return result.data;}
async function connect(token){
  const socket=io(base,{auth:{token},transports:['websocket'],reconnection:false,timeout:4000});
  try{await new Promise((resolve,reject)=>{socket.once('connect',resolve);socket.once('connect_error',reject);});return socket;}
  catch(error){socket.disconnect();throw error;}
}

test('Tech Hub formats, membership, GitHub links and scoped club administration', {timeout:60000,skip:!hasFixtures},async()=>{
  const a=await login(first),b=await login(second);
  assert.equal((await call('/tech-hub')).status,401);
  assert.equal((await call('/communities/tech-hub','GET',undefined,a.token)).status,200);
  const project={body:`Project ${Date.now()}`,category:'software',format:'project',githubUrl:'https://github.com/example/campus-project'};
  assert.equal((await call('/communities/tech-hub/join','POST',{},a.token)).status,403);
  assert.equal((await call('/tech-hub/member-chat','GET',undefined,b.token)).status,403);
  assert.equal((await call('/tech-hub','POST',project,b.token)).status,403);
  const chat=await call('/tech-hub/member-chat','GET',undefined,a.token);
  assert.equal(chat.status,200);
  const memberSocket=await connect(a.token);
  try{
    const visitorSocket=await connect(b.token);
    try{
      assert.deepEqual(await memberSocket.timeout(3000).emitWithAck('conversation:subscribe',{conversationId:chat.data.id}),{ok:true});
      assert.deepEqual(await visitorSocket.timeout(3000).emitWithAck('conversation:subscribe',{conversationId:chat.data.id}),{ok:false,error:'CONVERSATION_FORBIDDEN'});
    }finally{visitorSocket.disconnect();}
  }finally{memberSocket.disconnect();}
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
  assert.equal((await call(`/tech-hub/${created.data.id}`,'DELETE',undefined,b.token)).status,403);
  assert.equal((await call(`/tech-hub/${created.data.id}`,'DELETE',undefined,a.token)).status,200);
  assert.equal((await call(`/tech-hub/${team.data.id}`,'DELETE',undefined,a.token)).status,200);
});
