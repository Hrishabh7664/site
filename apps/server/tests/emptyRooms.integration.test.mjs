import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { io } from 'socket.io-client';

const enabled=process.env.TEST_EMPTY_ROOMS==='1';
const base=process.env.TEST_API_BASE,mailpit=process.env.TEST_MAILPIT_BASE;
const games=[
  ['slither','Arena 1','ffa'],['paperio','Campus','ffa'],
  ['chess','Classic','blitz'],['tankwars','Dust','ffa']
];
async function call(path,token,body) {
  const response=await fetch(`${base}/api${path}`,{method:body===undefined?'GET':'POST',
    signal:AbortSignal.timeout(5000),
    headers:{...(token&&{authorization:`Bearer ${token}`}),...(body!==undefined&&{'content-type':'application/json'})},
    body:body===undefined?undefined:JSON.stringify(body)});
  return {status:response.status,data:await response.json()};
}
async function account() {
  const email=`room.testing${randomBytes(5).toString('hex')}_it_2025@tsdcem.ac.in`;
  assert.equal((await call('/auth/register',undefined,{email,password:randomBytes(16).toString('hex')})).status,202);
  const message=await fetch(`${mailpit}/view/latest.txt?query=${encodeURIComponent(`to:${email}`)}`);
  const code=(await message.text()).match(/\b\d{6}\b/)?.[0];
  assert.ok(code,'Expected test mailbox verification');
  const result=await call('/auth/verification/confirm',undefined,{email,code});
  assert.equal(result.status,200);
  return result.data;
}
const poll=async (probe,timeout=5500)=>{
  const until=performance.now()+timeout;
  do{
    const value=await probe();if(value)return value;
    await delay(30);
  }while(performance.now()<until);
  assert.fail('Timed out observing room state');
};
const accepted=(response,status=200)=>{
  assert.equal(response.status,status,JSON.stringify(response.data?.error));
  return response.data;
};
const open=(sockets,account,handoff)=>{
  const socket=io(base,{path:handoff?.connection.socketPath,auth:{token:account.token,sessionId:handoff?.sessionId},
    autoConnect:false,reconnection:false,forceNew:true,transports:['websocket']});
  sockets.add(socket);
  return socket;
};
async function connect(socket,event){
  const received=once(socket,event,{signal:AbortSignal.timeout(5000)});
  socket.connect();
  return received;
}

test('waiting lobby countdown and four authoritative games clean up when empty', {skip:!enabled,timeout:55000}, async()=>{
  assert.ok(base&&mailpit);
  const {pool,redis}=await import('../dist/db/clients.js');
  const sockets=new Set();
  try{
    const [a,b,...players]=await Promise.all(Array.from({length:10},()=>account()));
    const lobby=open(sockets,a);
    await connect(lobby,'connect');
    lobby.emit('arcade:enter');
    await poll(()=>redis.sismember('presence:arcade',a.user.id));
    const waiting=accepted(await call('/rooms',a.token,{gameId:'slither',map:'Arena 1',mode:'ffa',visibility:'public',maxPlayers:2}));
    lobby.disconnect();
    await delay(950);
    const returned=open(sockets,a);
    await connect(returned,'connect');
    returned.emit('arcade:enter');
    await delay(2500);
    accepted(await call(`/rooms/code/${waiting.code}`,a.token));
    const watcher=open(sockets,b);
    await connect(watcher,'connect');
    const removed=once(watcher,'room:removed',{signal:AbortSignal.timeout(5500)});
    void removed.catch(()=>{});
    const leftAt=performance.now();
    returned.emit('arcade:leave');
    const [event]=await removed;
    assert.equal(event.code,waiting.code);
    assert.ok(performance.now()-leftAt>=2800&&performance.now()-leftAt<4400);
    assert.equal(returned.connected,true,'Leaving the arcade does not require signing out of Guild');
    assert.equal((await call(`/rooms/code/${waiting.code}`,a.token)).status,404);
    assert.equal(await redis.get(`userRoom:${a.user.id}`),null);
    assert.equal(await redis.sismember('quickmatch:slither',waiting.code),0);
    const left=accepted(await call('/rooms',b.token,{gameId:'slither',map:'Arena 1',mode:'ffa',visibility:'private',maxPlayers:2}));
    accepted(await call(`/rooms/${left.code}/leave`,b.token,{}));
    assert.equal(accepted(await call(`/rooms/code/${left.code}`,b.token)).players.length,0);
    await poll(async()=>!(await redis.exists(`room:${left.code}`)));

    const started=await Promise.all(games.map(async([gameId,map,mode],index)=>{
      const host=players[index*2],guest=players[index*2+1];
      const room=accepted(await call('/rooms',host.token,{gameId,map,mode,visibility:'public',maxPlayers:2}));
      accepted(await call(`/rooms/${room.code}/join`,guest.token,{}));
      accepted(await call(`/rooms/${room.code}/ready`,guest.token,{}));
      const handoff=accepted(await call(`/rooms/${room.code}/start`,host.token,{}));
      const first=open(sockets,host,handoff),second=open(sockets,guest,handoff);
      await Promise.all([connect(first,'game:snapshot'),connect(second,'game:snapshot')]);
      return {gameId,host,guest,room,handoff,first,second};
    }));
    assert.ok(new Set(started.map(row=>row.handoff.connection.serverId)).size>1);
    const livePresence=await poll(async()=>{
      const state=accepted(await call('/presence',b.token));
      return state.activeMatches===4&&state.activePlayers===8&&state;
    });
    assert.equal(livePresence.onlineByGame.chess,2);
    const [protectedRoom,...otherRooms]=started;
    protectedRoom.second.disconnect();
    const dropped=otherRooms.map(entry=>{
      const disconnectedAt=performance.now();
      entry.first.disconnect();entry.second.disconnect();
      return {...entry,disconnectedAt};
    });
    const closed=await Promise.all(dropped.map(async entry=>{
      await poll(async()=>{
        const match=await pool.query('SELECT status FROM game_matches WHERE id=$1',[entry.handoff.sessionId]);
        return match.rows[0]?.status==='abandoned';
      });
      const elapsed=performance.now()-entry.disconnectedAt;
      assert.ok(elapsed>=2800&&elapsed<4400,`${entry.gameId} cleanup took ${Math.round(elapsed)} ms`);
      return elapsed;
    }));
    assert.ok(closed.length===3);
    assert.equal(await redis.exists(`game:session:${protectedRoom.handoff.sessionId}:owner`),1);
    // Keep one match active while other rooms expire, then test its own grace window.
    protectedRoom.first.disconnect();
    await delay(900);
    const again=open(sockets,protectedRoom.host,protectedRoom.handoff);
    await connect(again,'game:snapshot');
    await delay(2400);
    assert.equal(await redis.exists(`game:session:${protectedRoom.handoff.sessionId}:owner`),1);
    accepted(await call(`/rooms/${protectedRoom.room.code}/leave`,protectedRoom.host.token,{}));
    await poll(async()=>!again.connected);
    await poll(async()=>{
      const result=await pool.query('SELECT status FROM game_matches WHERE id=$1',[protectedRoom.handoff.sessionId]);
      return result.rows[0]?.status==='abandoned';
    });
    for(const {room,host,guest,handoff} of started){
      assert.equal((await call(`/rooms/code/${room.code}`,host.token)).status,404);
      assert.equal(await redis.exists(`game:session:${handoff.sessionId}:owner`,`game:handoff:${handoff.sessionId}`,`room:${room.code}:members`,
        `userRoom:${host.user.id}`,`userRoom:${guest.user.id}`),0);
      assert.equal(await redis.zscore(`gameserver:instance:${handoff.connection.serverId}:rooms`,handoff.sessionId),null);
      const scores=await pool.query('SELECT score::int,rank,winner FROM game_match_participants WHERE match_id=$1',[handoff.sessionId]);
      assert.deepEqual(scores.rows,[{score:0,rank:null,winner:false},{score:0,rank:null,winner:false}]);
      const late=open(sockets,host,handoff);
      await connect(late,'connect_error');
      assert.equal(late.connected,false);
    }
    await poll(async()=>{
      const counts=accepted(await call('/presence',b.token));
      return counts.activeMatches===0&&counts.activePlayers===0&&counts.activeRooms===0;
    });
    for(const owner of ['game-server','game-server-2']){
      const metrics=await (await fetch(`http://${owner}:3100/metrics`)).json();
      assert.equal(metrics.rooms,0);
      assert.deepEqual(metrics.roomMetrics,[]);
    }
    const host=players[0];
    const noShow=accepted(await call('/rooms',host.token,{gameId:'slither',map:'Arena 1',mode:'ffa',visibility:'private',maxPlayers:2}));
    const reservation=accepted(await call(`/rooms/${noShow.code}/start`,host.token,{}));
    await poll(async()=>{
      const result=await pool.query('SELECT status FROM game_matches WHERE id=$1',[reservation.sessionId]);
      return result.rows[0]?.status==='abandoned';
    });
  }finally{
    sockets.forEach(socket=>socket.disconnect());
    redis.disconnect();
    await pool.end();
  }
});
