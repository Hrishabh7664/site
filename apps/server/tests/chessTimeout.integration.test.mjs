import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { io } from 'socket.io-client';

const base=process.env.TEST_API_BASE, mailbox=process.env.TEST_MAILPIT_BASE;
async function api(path, body, token) {
  const response=await fetch(`${base}/api${path}`,{
    method:body===undefined?'GET':'POST',signal:AbortSignal.timeout(5000),
    headers:{...(token&&{Authorization:`Bearer ${token}`}),...(body&&{'Content-Type':'application/json'})},
    body:body===undefined?undefined:JSON.stringify(body)
  });
  assert.ok(response.ok,`${path}: HTTP ${response.status}`);
  return response.json();
}
async function player() {
  const email=`clock.probe${randomBytes(5).toString('hex')}_it_2025@tsdcem.ac.in`;
  await api('/auth/register',{email,password:randomBytes(20).toString('hex')});
  const reply=await fetch(`${mailbox}/view/latest.txt?query=${encodeURIComponent(`to:${email}`)}`);
  const code=(await reply.text()).match(/\b\d{6}\b/)?.[0];
  assert.ok(code,'Expected isolated verification message');
  return api('/auth/verification/confirm',{email,code});
}

test('a real 3+0 match times out on the authoritative clock', {skip:process.env.TEST_CHESS_TIMEOUT!=='1',timeout:205000},async()=>{
  assert.ok(base&&mailbox,'Configure an isolated Mailpit stack');
  const [white,black]=await Promise.all([player(),player()]);
  const room=await api('/rooms',{gameId:'chess',visibility:'private',mode:'blitz',map:'Classic',maxPlayers:2},white.token);
  await api(`/rooms/${room.code}/join`,{},black.token);
  await api(`/rooms/${room.code}/ready`,{},black.token);
  const handoff=await api(`/rooms/${room.code}/start`,{},white.token);
  assert.equal(handoff.config.clockSeconds,180);
  const games=[white,black].map(account=>io(base,{path:handoff.connection.socketPath,
    auth:{token:account.token,sessionId:handoff.sessionId},transports:['websocket'],autoConnect:false}));
  try{
    const ended=once(games[1],'game:ended',{signal:AbortSignal.timeout(195000)});
    void ended.catch(()=>{});
    let finalState;
    games[1].on('game:snapshot',snapshot=>{finalState=snapshot;});
    const start=performance.now();
    games.forEach(socket=>socket.connect());
    const [result]=await ended;
    assert.ok(performance.now()-start>=179000&&performance.now()-start<=190000);
    assert.equal(result.persisted,true);
    assert.equal(finalState.reason,'clock');
    assert.equal(finalState.whiteMs,0);
    assert.equal(finalState.blackMs,180000);
    assert.equal(result.players.find(player=>player.winner).userId,black.user.id);
    const history=await api('/matches',undefined,black.token);
    assert.ok(history.matches.some(match=>match.id===handoff.sessionId&&match.winner&&match.clockSeconds===180));
  }finally{games.forEach(socket=>socket.disconnect());}
});
