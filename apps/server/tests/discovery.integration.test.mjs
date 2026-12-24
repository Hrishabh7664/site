import test from 'node:test';
import assert from 'node:assert/strict';

const base=process.env.TEST_API_BASE??'http://localhost:8080';
const first={email:process.env.TEST_DISCOVERY_EMAIL_A,password:process.env.TEST_DISCOVERY_PASSWORD};
const second={email:process.env.TEST_DISCOVERY_EMAIL_B,password:process.env.TEST_DISCOVERY_PASSWORD};
if(!first.email||!second.email||!first.password)throw Error('Discovery test accounts missing');
async function call(path,method='GET',body,token){const response=await fetch(`${base}/api${path}`,{method,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,data:await response.json()};}
async function login(account){const result=await call('/auth/login','POST',account);assert.equal(result.status,200);return result.data;}
function preferences(optIn=true){return {optIn,hobbies:['Hiking'],games:['Chess'],technicalInterests:['Robotics'],careerGoals:['Open source'],personalityPreferences:['Collaborative']};}

test('opt-in deterministic discovery respects privacy, friendship, blocks and group interests', {timeout:60000},async()=>{
  const a=await login(first),b=await login(second);
  assert.equal((await call('/discovery/me')).status,401);
  assert.equal((await call('/discovery/recommendations','GET',undefined,a.token)).status,403);
  assert.equal((await call('/discovery/me','PUT',{...preferences(),hobbies:['Same','same']},a.token)).status,400);
  assert.equal((await call('/profile/me','PATCH',{privacyProfile:'college',interests:['Robotics'],skills:['TypeScript']},a.token)).status,200);
  assert.equal((await call('/profile/me','PATCH',{privacyProfile:'college',interests:['Robotics'],skills:['TypeScript']},b.token)).status,200);
  assert.equal((await call('/discovery/me','PUT',preferences(),a.token)).status,200);
  assert.equal((await call('/discovery/me','PUT',preferences(),b.token)).status,200);
  const daily=await call('/discovery/recommendations?mode=daily','GET',undefined,a.token);assert.equal(daily.status,200);
  const matched=daily.data.items.find(item=>item.id===b.user.id);assert.ok(matched);assert.ok(matched.shared.Interests.includes('Robotics'));
  assert.equal(JSON.stringify(matched).includes(b.user.email),false);assert.equal(matched.email,undefined);assert.equal(matched.name,undefined);
  assert.deepEqual((await call('/discovery/recommendations?mode=daily','GET',undefined,a.token)).data.items.map(item=>item.id),daily.data.items.map(item=>item.id));
  assert.ok((await call('/discovery/recommendations?mode=all','GET',undefined,a.token)).data.items.some(item=>item.id===b.user.id));
  const group=await call('/communities','POST',{name:`Robotics discovery ${Date.now()}`,type:'interest',visibility:'public'},a.token);assert.equal(group.status,201);
  assert.ok((await call('/discovery/groups','GET',undefined,a.token)).data.items.some(item=>item.slug===group.data.slug));
  assert.equal((await call('/profile/me','PATCH',{privacyProfile:'private'},b.token)).status,200);
  assert.equal((await call('/discovery/me','GET',undefined,b.token)).data.optIn,false);
  assert.equal((await call('/discovery/recommendations?mode=all','GET',undefined,a.token)).data.items.some(item=>item.id===b.user.id),false);
  assert.equal((await call('/discovery/me','PUT',preferences(),b.token)).status,400);
  assert.equal((await call('/profile/me','PATCH',{privacyProfile:'college'},b.token)).status,200);
  assert.equal((await call('/discovery/me','PUT',preferences(),b.token)).status,200);
  assert.equal((await call('/blocks','POST',{userId:b.user.id},a.token)).status,200);
  assert.equal((await call('/discovery/recommendations?mode=all','GET',undefined,a.token)).data.items.some(item=>item.id===b.user.id),false);
  assert.equal((await call(`/blocks/${b.user.id}`,'DELETE',undefined,a.token)).status,200);
  const request=await call('/friends/requests','POST',{userId:b.user.id},a.token);assert.equal(request.status,201);
  assert.equal((await call('/discovery/recommendations?mode=all','GET',undefined,a.token)).data.items.some(item=>item.id===b.user.id),false);
  assert.equal((await call(`/friends/requests/${request.data.id}/cancel`,'POST',{},a.token)).status,200);
  assert.equal((await call('/discovery/me','PUT',preferences(false),a.token)).status,200);
  assert.equal((await call('/discovery/me','PUT',preferences(false),b.token)).status,200);
});
