import test from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';

const base=process.env.TEST_API_BASE??'http://localhost:8080';
const mailpit=process.env.TEST_MAILPIT_BASE??'http://localhost:8025';
const domain=process.env.TEST_COLLEGE_DOMAIN;
if(!domain)throw Error('TEST_COLLEGE_DOMAIN is required');
async function call(path,method='GET',body,token){const response=await fetch(`${base}/api${path}`,{method,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,data:await response.json()};}
async function create(label){const email=`test.notice${Date.now()}${label}_it_2025@${domain}`,password='Notice-Test-2026!';const registration=await call('/auth/register','POST',{email,password,name:`Notice ${label}`,visibleName:`Notice${label}${Date.now().toString().slice(-5)}`});assert.equal(registration.status,202,JSON.stringify(registration.data));const mail=await fetch(`${mailpit}/view/latest.txt?query=${encodeURIComponent(`to:${email}`)}`);assert.equal(mail.status,200);const code=/\b\d{6}\b/.exec(await mail.text())?.[0];assert.ok(code);const verified=await call('/auth/verification/confirm','POST',{email,code});assert.equal(verified.status,200);const profile=await call('/profile/me','GET',undefined,verified.data.token);return {id:verified.data.user.id,token:verified.data.token,username:profile.data.username};}
async function connect(token){return new Promise((resolve,reject)=>{const socket=io(base,{auth:{token},transports:['websocket'],reconnection:false,timeout:4000});socket.once('connect',()=>resolve(socket));socket.once('connect_error',reject);});}

test('persistent notifications, sockets, preferences, pagination and privacy', {timeout:60000},async()=>{
  const a=await create('a'),b=await create('b');const socket=await connect(b.token);
  try{
    assert.equal((await call('/notifications')).status,401);
    const delivered=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('No socket notification')),5000);socket.once('notification:new',value=>{clearTimeout(timer);resolve(value);});});
    const request=await call('/friends/requests','POST',{userId:b.id},a.token);assert.equal(request.status,201,JSON.stringify(request.data));const event=await delivered;assert.equal(event.type,'friend_request');assert.equal(event.body,'You have a new friend request.');assert.equal(event.actorId,undefined);
    assert.equal((await call('/notifications/unread-count','GET',undefined,b.token)).data.unreadCount,1);
    const first=await call('/notifications?limit=1','GET',undefined,b.token);assert.equal(first.status,200);assert.equal(first.data.items.length,1);assert.equal(first.data.items[0].actorId,undefined);
    assert.equal((await call(`/notifications/${first.data.items[0].id}/read`,'POST',{},a.token)).status,404);
    assert.equal((await call(`/notifications/${first.data.items[0].id}/read`,'POST',{},b.token)).data.unreadCount,0);
    assert.equal((await call(`/friends/requests/${request.data.id}/accept`,'POST',{},b.token)).status,200);
    assert.equal((await call('/notifications/unread-count','GET',undefined,a.token)).data.unreadCount,1);
    assert.equal((await call('/notifications/preferences','PUT',{type:'reply',enabled:false},b.token)).status,200);
    const post=await call('/posts','POST',{body:'Notification test discussion',kind:'text'},b.token);assert.equal(post.status,201);
    const comment=await call(`/posts/${post.data.id}/comments`,'POST',{body:'A first reply'},a.token);assert.equal(comment.status,201);
    assert.equal((await call('/notifications/unread-count','GET',undefined,b.token)).data.unreadCount,0);
    const mention=await call('/posts','POST',{body:`Hello @${b.username}`,kind:'text'},a.token);assert.equal(mention.status,201);
    const list=await call('/notifications?limit=1','GET',undefined,b.token);assert.equal(list.data.items[0].type,'mention');assert.ok(list.data.nextCursor);
    const older=await call(`/notifications?limit=1&cursor=${encodeURIComponent(list.data.nextCursor)}`,'GET',undefined,b.token);assert.equal(older.data.items[0].type,'friend_request');
    const direct=await call('/conversations/direct','POST',{userId:b.id},a.token);assert.equal(direct.status,201);
    const message=await call(`/conversations/${direct.data.id}/messages`,'POST',{kind:'text',body:'Notification delivery'},a.token);assert.equal(message.status,201);
    assert.equal((await call('/notifications?limit=1','GET',undefined,b.token)).data.items[0].type,'message');
    assert.equal((await call(`/conversations/${direct.data.id}/mute`,'PATCH',{minutes:60},b.token)).status,200);
    assert.equal((await call(`/conversations/${direct.data.id}/messages`,'POST',{kind:'text',body:'Muted delivery'},a.token)).status,201);
    assert.equal((await call('/notifications?limit=1','GET',undefined,b.token)).data.items[0].type,'message');
    assert.equal((await call('/notifications/read-all','POST',{},b.token)).data.unreadCount,0);
    assert.equal((await call('/blocks','POST',{userId:a.id},b.token)).status,200);
    assert.equal((await call('/notifications','GET',undefined,b.token)).data.items.length,0);
    assert.equal((await call('/notifications/preferences','PUT',{type:'unknown',enabled:false},b.token)).status,400);
  }finally{socket.disconnect();}
});
