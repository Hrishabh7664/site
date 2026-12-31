import test from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';

const base=process.env.TEST_API_BASE??'http://localhost:8080',mailpit=process.env.TEST_MAILPIT_BASE??'http://localhost:8025',domain=process.env.TEST_COLLEGE_DOMAIN;
if(!domain)throw Error('TEST_COLLEGE_DOMAIN is required');
async function call(path,method='GET',body,token){const response=await fetch(`${base}/api${path}`,{method,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,data:await response.json()};}
async function register(label){const email=`test.message${Date.now()}${label.toLowerCase()}_it_2025@${domain}`;
  assert.equal((await call('/auth/register','POST',{email,password:'Message-Test-2026!',name:`Message ${label}`,visibleName:`Msg${label}${Date.now().toString().slice(-5)}`})).status,202);
  const mail=await fetch(`${mailpit}/view/latest.txt?query=${encodeURIComponent(`to:${email}`)}`);assert.equal(mail.status,200);const code=/\b\d{6}\b/.exec(await mail.text())?.[0];assert.ok(code);
  const result=await call('/auth/verification/confirm','POST',{email,code});assert.equal(result.status,200);return {id:result.data.user.id,token:result.data.token};}
async function account(label){const email=process.env[`TEST_MESSAGE_EMAIL_${label}`],password=process.env.TEST_MESSAGE_PASSWORD;
  if(!email||!password)return register(label);
  const result=await call('/auth/login','POST',{email,password});assert.equal(result.status,200);return {id:result.data.user.id,token:result.data.token};}
async function connect(token){return new Promise((resolve,reject)=>{const socket=io(base,{auth:{token},transports:['websocket'],reconnection:false,timeout:4000});socket.once('connect',()=>resolve(socket));socket.once('connect_error',reject);});}
async function ack(socket,event,payload){return new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error(`${event} timed out`)),4000);socket.emit(event,payload,result=>{clearTimeout(timeout);resolve(result);});});}
async function befriend(first,second){const sent=await call('/friends/requests','POST',{userId:second.id},first.token);if(sent.status===409)return;assert.equal(sent.status,201);assert.equal((await call(`/friends/requests/${sent.data.id}/accept`,'POST',{},second.token)).status,200);}

test('private and group messages persist before realtime delivery and enforce membership', {timeout:60000},async()=>{
  const a=await account('A'),b=await account('B'),c=await account('C');
  for(const [first,second] of [[a,b],[b,a],[a,c],[c,a],[b,c],[c,b]])await call(`/blocks/${second.id}`,'DELETE',undefined,first.token);
  await befriend(a,b);await befriend(a,c);
  const direct=await call('/conversations/direct','POST',{userId:b.id},a.token);assert.ok([200,201].includes(direct.status));const id=direct.data.id;
  assert.equal((await call('/conversations/direct','POST',{userId:a.id},b.token)).data.id,id);
  assert.equal((await call(`/conversations/${id}`,'GET',undefined,c.token)).status,403);
  assert.equal((await call(`/conversations/${id}/messages`,'GET',undefined,c.token)).status,403);
  assert.equal((await call(`/conversations/${id}/read`,'POST',{},b.token)).status,200);
  const first=await call(`/conversations/${id}/messages`,'POST',{kind:'text',body:'Persistent hello'},a.token);assert.equal(first.status,201);
  assert.equal(first.data.senderId,a.id);
  assert.equal((await call(`/conversations/${id}/messages`,'POST',{kind:'text',body:'Second persisted message'},a.token)).status,201);
  assert.ok((await call(`/conversations/${id}/messages`,'GET',undefined,b.token)).data.items.some(item=>item.body==='Persistent hello'));
  const firstPage=await call(`/conversations/${id}/messages?limit=1`,'GET',undefined,b.token);assert.ok(firstPage.data.nextCursor);
  const secondPage=await call(`/conversations/${id}/messages?limit=1&cursor=${encodeURIComponent(firstPage.data.nextCursor)}`,'GET',undefined,b.token);
  assert.notEqual(firstPage.data.items[0].id,secondPage.data.items[0].id);
  const listed=await call('/conversations','GET',undefined,b.token);assert.equal(listed.data.items.find(item=>item.id===id).unreadCount,2);
  assert.equal((await call(`/conversations/${id}/read`,'POST',{},b.token)).status,200);
  assert.equal((await call('/conversations','GET',undefined,b.token)).data.items.find(item=>item.id===id).unreadCount,0);
  assert.equal((await call(`/conversations/${id}/mute`,'PATCH',{minutes:60},b.token)).status,200);
  assert.equal((await call(`/conversations/${id}/mute`,'PATCH',{minutes:0},b.token)).data.mutedUntil,null);
  assert.equal((await call(`/messages/${first.data.id}/report`,'POST',{reason:'Integration report'},c.token)).status,403);
  assert.equal((await call(`/messages/${first.data.id}/report`,'POST',{reason:'Integration report'},b.token)).status,202);
  const socketA=await connect(a.token),socketB=await connect(b.token),socketC=await connect(c.token);
  try{
    assert.deepEqual(await ack(socketB,'conversation:subscribe',{conversationId:id}),{ok:true});
    assert.deepEqual(await ack(socketC,'conversation:subscribe',{conversationId:id}),{ok:false,error:'CONVERSATION_FORBIDDEN'});
    assert.equal((await ack(socketC,'message:send',{conversationId:id,message:{kind:'text',body:'Spoofed'}})).ok,false);
    const delivered=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('message delivery timed out')),4000);socketB.once('message:new',message=>{clearTimeout(timer);resolve(message);});});
    const sent=await ack(socketA,'message:send',{conversationId:id,message:{kind:'text',body:'Socket persisted first'}});assert.equal(sent.ok,true);
    const received=await delivered;assert.equal(received.id,sent.message.id);
    assert.ok((await call(`/conversations/${id}/messages`,'GET',undefined,b.token)).data.items.some(item=>item.id===received.id));
    const typing=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('typing timed out')),4000);socketB.once('message:typing',event=>{clearTimeout(timer);resolve(event);});});
    assert.equal((await ack(socketA,'message:typing',{conversationId:id,active:true})).ok,true);assert.equal((await typing).userId,a.id);
    const presence=await call(`/conversations/${id}/presence`,'GET',undefined,a.token);assert.ok(presence.data.onlineUserIds.includes(b.id));
  }finally{socketA.disconnect();socketB.disconnect();socketC.disconnect();}
  const group=await call('/conversations/groups','POST',{name:'Integration group',memberIds:[b.id,c.id]},a.token);assert.equal(group.status,201);const groupId=group.data.id;
  assert.equal((await call(`/conversations/${groupId}`,'GET',undefined,c.token)).status,200);
  assert.equal((await call(`/conversations/${groupId}/members`,'POST',{userId:b.id},b.token)).status,403);
  const pdf=Buffer.from('%PDF-1.4\n1 0 obj <<>> endobj\n%%EOF');const uploaded=await fetch(`${base}/api/media`,{method:'POST',headers:{Authorization:`Bearer ${a.token}`,'Content-Type':'application/octet-stream'},body:pdf});assert.equal(uploaded.status,201);const asset=await uploaded.json();
  const attached=await call(`/conversations/${groupId}/messages`,'POST',{kind:'attachment',assetId:asset.id,body:'Notes'},a.token);assert.equal(attached.status,201);
  const quote=await call(`/conversations/${groupId}/messages`,'POST',{kind:'text',body:'I will read these.',replyToId:attached.data.id},b.token);
  assert.equal(quote.status,201);assert.equal(quote.data.replyTo.body,'Notes');
  assert.equal((await call(`/conversations/${groupId}/messages`,'POST',{kind:'text',body:'Wrong conversation',replyToId:first.data.id},b.token)).status,400);
  const history=await call(`/conversations/${groupId}/messages`,'GET',undefined,c.token);
  assert.equal(history.data.items.find(item=>item.id===quote.data.id).replyTo.id,attached.data.id);
  assert.equal((await fetch(`${base}/api/media/${asset.id}`,{headers:{Authorization:`Bearer ${b.token}`}})).status,200);
  assert.equal((await call(`/conversations/${groupId}/members/${c.id}`,'DELETE',undefined,b.token)).status,403);
  assert.equal((await call(`/conversations/${groupId}/members/${c.id}`,'DELETE',undefined,a.token)).status,200);
  assert.equal((await call(`/conversations/${groupId}`,'GET',undefined,c.token)).status,403);
  assert.equal((await fetch(`${base}/api/media/${asset.id}`,{headers:{Authorization:`Bearer ${c.token}`}})).status,403);
  assert.equal((await call(`/conversations/${groupId}/members/${b.id}`,'PATCH',{role:'admin'},a.token)).status,200);
  assert.equal((await call(`/conversations/${groupId}/members/${a.id}`,'DELETE',undefined,a.token)).status,200);
  assert.equal((await call(`/conversations/${groupId}`,'GET',undefined,b.token)).data.members.length,1);
  assert.equal((await call('/blocks','POST',{userId:b.id},a.token)).status,200);
  assert.equal((await call(`/conversations/${id}/messages`,'GET',undefined,b.token)).status,403);
  assert.equal((await call(`/conversations/${id}/messages`,'POST',{kind:'text',body:'Blocked'},b.token)).status,403);
});

test('message requests limit first contact, protect privacy and require the recipient to accept', {timeout:60000},async()=>{
  const a=await register('RequestA'),b=await register('RequestB'),c=await register('RequestC');
  const created=await call('/conversations/direct','POST',{userId:b.id},a.token);
  assert.equal(created.status,201);
  const id=created.data.id;
  const path=`/conversations/${id}`;
  assert.equal((await call(path,'GET',undefined,b.token)).status,403);
  const msg={kind:'text',body:'Hello from a classmate'};
  const sent=await Promise.all([call(path+'/messages','POST',msg,a.token),call(path+'/messages','POST',msg,a.token)]);
  assert.deepEqual(sent.map(result=>result.status).sort(),[201,403]);
  assert.equal((await call(path+'/messages','POST',msg,b.token)).status,403);
  assert.equal((await call(path+'/presence','GET',undefined,b.token)).data.onlineUserIds.length,0);
  const session=await connect(b.token);
  try{assert.deepEqual(await ack(session,'conversation:subscribe',{conversationId:id}),{ok:false,error:'CONVERSATION_FORBIDDEN'});}
  finally{session.disconnect();}
  const inbox=await call('/conversations?inbox=requests','GET',undefined,b.token);
  assert.ok(inbox.data.items.some(item=>item.id===id&&item.requestDirection==='incoming'&&item.unreadCount===1));
  assert.ok(!(await call('/conversations','GET',undefined,b.token)).data.items.some(item=>item.id===id));
  const decision=path+'/request-decision';
  assert.equal((await call(decision,'POST',{decision:'accept'},a.token)).status,403);
  assert.equal((await call(decision,'POST',{decision:'accept'},c.token)).status,403);
  assert.equal((await call(decision,'POST',{decision:'accept'},b.token)).status,200);
  assert.equal((await call(path+'/messages','POST',{kind:'text',body:'Hello back'},b.token)).status,201);
  assert.equal((await call('/friends/status/'+b.id,'GET',undefined,a.token)).data.status,'none');
  await call('/profile/me','PATCH',{privacyProfile:'private'},c.token);
  assert.equal((await call('/conversations/direct','POST',{userId:c.id},a.token)).status,403);
  const outgoing=await call('/conversations/direct','POST',{userId:a.id},c.token);
  assert.equal(outgoing.status,201);
  const decline=`/conversations/${outgoing.data.id}`;
  const reported=await call(decline+'/messages','POST',msg,c.token);
  assert.equal(reported.status,201);
  assert.equal((await call(`/messages/${reported.data.id}/report`,'POST',{reason:'Please review this unsolicited message'},a.token)).status,202);
  assert.equal((await call(decline+'/request-decision','POST',{decision:'decline'},a.token)).status,200);
  assert.equal((await call(decline+'/messages','GET',undefined,c.token)).status,403);
  assert.equal((await call('/conversations/direct','POST',{userId:a.id},c.token)).status,403);
  assert.equal((await call('/blocks','POST',{userId:b.id},a.token)).status,200);
  assert.equal((await call(path+'/messages','POST',msg,b.token)).status,403);
});
