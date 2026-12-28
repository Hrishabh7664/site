import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { io } from 'socket.io-client';

const base=process.env.TEST_API_BASE, mailpit=process.env.TEST_MAILPIT_BASE;
const adminPassword=process.env.TEST_GUILD_MASTER_PASSWORD;
const reason={reason:'privacy_request',confirm:'DELETE'};

async function call(path,method='GET',token,body) {
  const response=await fetch(`${base}/api${path}`,{method,signal:AbortSignal.timeout(10000),
    headers:{...(token&&{authorization:`Bearer ${token}`}),...(body!==undefined&&{'content-type':'application/json'})},
    body:body===undefined?undefined:JSON.stringify(body)});
  return {status:response.status,data:await response.json()};
}
async function codeFor(email) {
  const message=await fetch(`${mailpit}/view/latest.txt?query=${encodeURIComponent(`to:${email}`)}`);
  assert.ok(message.ok);
  const code=(await message.text()).match(/\b\d{6}\b/)?.[0];
  assert.ok(code,'Mailpit should contain the requested code');
  return code;
}
async function account(email=`delete.fixture${randomBytes(4).toString('hex')}_it_2025@tsdcem.ac.in`) {
  const password=randomBytes(20).toString('hex');
  assert.equal((await call('/auth/register','POST',undefined,{email,password})).status,202);
  const verified=await call('/auth/verification/confirm','POST',undefined,{email,code:await codeFor(email)});
  assert.equal(verified.status,200);
  return {...verified.data,email};
}

test('Guild Master deletion preserves shared data and permits fresh verified registration', {skip:!adminPassword,timeout:60000}, async()=>{
  assert.ok(base&&mailpit);
  const email='guild3935@gmail.com';
  await call('/admin/auth/verify-email','POST',undefined,{email,code:await codeFor(email)});
  assert.equal((await call('/admin/auth/login','POST',undefined,{email,password:adminPassword})).status,202);
  const auth=await call('/admin/auth/confirm','POST',undefined,{email,code:await codeFor(email)});
  assert.equal(auth.status,200);
  const admin=auth.data.token;
  const [a,b,banned]=await Promise.all([account(),account(),account()]);
  assert.equal((await call(`/admin/users/${a.user.id}`,'DELETE',b.token,reason)).status,403);
  assert.equal((await call(`/admin/users/${auth.data.user.id}`,'DELETE',admin,reason)).status,403);
  assert.equal((await call(`/admin/users/${a.user.id}`,'DELETE',admin,{reason:'privacy_request'})).status,400);
  const sent=await call('/friends/requests','POST',a.token,{userId:b.user.id});
  assert.equal(sent.status,201);
  assert.equal((await call(`/friends/requests/${sent.data.id}/accept`,'POST',b.token,{})).status,200);
  const direct=await call('/conversations/direct','POST',a.token,{userId:b.user.id});
  assert.equal(direct.status,201);
  const thread=`/conversations/${direct.data.id}/messages`;
  assert.equal((await call(thread,'POST',a.token,{kind:'text',body:'Erase this message'})).status,201);
  assert.equal((await call(thread,'POST',b.token,{kind:'text',body:'Preserve this message'})).status,201);
  const upload=async()=>{
    const response=await fetch(`${base}/api/media`,{method:'POST',headers:{authorization:`Bearer ${a.token}`,'content-type':'application/octet-stream'},
      body:Buffer.from('%PDF-1.4\n1 0 obj <<>> endobj\n%%EOF')});
    assert.equal(response.status,201);
    return (await response.json()).id;
  };
  const asset=await upload(),standalone=await upload();
  const post=await call('/posts','POST',a.token,{body:'Post to permanently delete',attachmentIds:[asset]});
  assert.equal(post.status,201);
  const authored=await call('/posts','POST',a.token,{body:'Post authored by account to erase'});
  assert.equal(authored.status,201);
  const replies=`/posts/${authored.data.id}/comments`;
  const first=await call(replies,'POST',a.token,{body:'Erase this comment'});
  assert.equal(first.status,201);
  assert.equal((await call(replies,'POST',b.token,{body:'Keep this reply',parentId:first.data.id})).status,201);
  assert.equal((await call(`/admin/content/comment/${first.data.id}`,'DELETE',admin,reason)).status,200);
  assert.equal((await call(replies,'GET',b.token)).data.items[0].parentId,null);
  assert.equal((await call(`/admin/content/post/${post.data.id}`,'DELETE',admin,reason)).status,200);
  assert.equal((await call(`/posts/${post.data.id}`,'GET',b.token)).status,404);
  assert.equal((await fetch(`${base}/api/media/${asset}`,{headers:{authorization:`Bearer ${a.token}`}})).status,404);
  assert.equal((await call(`/admin/content/attachment/${standalone}`,'DELETE',admin,reason)).status,200);
  const waiting=await call('/rooms','POST',a.token,{gameId:'slither',map:'Arena 1',mode:'ffa',visibility:'private',maxPlayers:2});
  assert.equal(waiting.status,200);
  const started=await call(`/rooms/${waiting.data.code}/start`,'POST',a.token,{});
  assert.equal(started.status,200);
  const lobby=io(base,{auth:{token:a.token},transports:['websocket'],reconnection:false,autoConnect:false});
  const game=io(base,{path:started.data.connection.socketPath,auth:{token:a.token,sessionId:started.data.sessionId},
    transports:['websocket'],reconnection:false,autoConnect:false});
  try {
    const connected=once(lobby,'connect',{signal:AbortSignal.timeout(5000)});
    const snapshot=once(game,'game:snapshot',{signal:AbortSignal.timeout(5000)});
    lobby.connect();
    game.connect();
    await Promise.all([connected,snapshot]);
    const disconnected=once(lobby,'disconnect',{signal:AbortSignal.timeout(5000)});
    const gameDisconnected=once(game,'disconnect',{signal:AbortSignal.timeout(5000)});
    const disconnectedFromBoth=Promise.all([disconnected,gameDisconnected]);
    void disconnectedFromBoth.catch(()=>{});
    assert.equal((await call(`/admin/users/${a.user.id}`,'DELETE',admin,reason)).status,200);
    await disconnectedFromBoth;
  } finally { lobby.disconnect();game.disconnect(); }
  assert.equal((await call('/me','GET',a.token)).status,401);
  assert.deepEqual((await call(thread,'GET',b.token)).data.items.map(row=>row.body),['Preserve this message']);
  assert.equal((await call(thread,'POST',b.token,{kind:'text',body:'This direct thread is now closed'})).status,403);
  assert.equal((await call(`/posts/${authored.data.id}`,'GET',b.token)).data.body,'[Deleted account post]');
  assert.equal((await call(replies,'GET',b.token)).data.items[0].body,'Keep this reply');
  assert.notEqual((await account(a.email)).user.id,a.user.id);
  assert.equal((await call(`/admin/users/${banned.user.id}/action`,'POST',admin,{action:'ban',confirm:'BAN',reason:'Disposable banned account fixture'})).status,200);
  assert.equal((await call(`/admin/users/${banned.user.id}`,'DELETE',admin,reason)).status,200);
  assert.equal((await call('/auth/register','POST',undefined,{email:banned.email,password:randomBytes(20).toString('hex')})).status,409);
  const audit=await call('/admin/audit','GET',admin);
  assert.ok(audit.data.items.some(item=>item.action==='account_deletion'&&item.targetId===a.user.id&&item.reason==='privacy_request'));
  assert.ok(!JSON.stringify(audit.data.items).includes(a.email));
});
