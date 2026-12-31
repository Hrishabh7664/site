import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';

test('two clients receive server snapshots and cannot join another owner', {skip:!process.env.TEST_NETWORK,timeout:20000},async()=>{
  const sessionId=randomUUID(),code=randomUUID().replaceAll('-','').slice(0,6).toUpperCase(),secret='network-test-secret-that-is-long-enough',id='test-'+randomUUID().slice(0,16);
  const handoff={sessionId,gameId:'slither',roomCode:code,hostId:'player-a',connection:{mode:'server_authoritative',serverId:id,socketPath:'/game/socket.io'},players:[{id:'player-a',username:'a',displayName:'A'},{id:'player-b',username:'b',displayName:'B'}],config:{map:'Arena 1',mode:'ffa',maxPlayers:2,durationSeconds:8}};
  const secondSessionId=randomUUID(),secondHandoff={...handoff,sessionId:secondSessionId,roomCode:randomUUID().replaceAll('-','').slice(0,6).toUpperCase()};
  const paperSessionId=randomUUID(),paperHandoff={...handoff,sessionId:paperSessionId,gameId:'paperio',roomCode:randomUUID().replaceAll('-','').slice(0,6).toUpperCase(),config:{...handoff.config,map:'Campus'}};
  const chessSessionId=randomUUID(),chessHandoff={...handoff,sessionId:chessSessionId,gameId:'chess',roomCode:randomUUID().replaceAll('-','').slice(0,6).toUpperCase(),config:{...handoff.config,map:'Classic',mode:'blitz',durationSeconds:1500}};
  const tankSessionId=randomUUID(),tankHandoff={...handoff,sessionId:tankSessionId,gameId:'tankwars',roomCode:randomUUID().replaceAll('-','').slice(0,6).toUpperCase(),config:{...handoff.config,map:'Dust',mode:'ffa'}};
  const secondOwnerId='test-'+randomUUID().slice(0,16),remoteSessionId=randomUUID(),remoteHandoff={...handoff,sessionId:remoteSessionId,roomCode:randomUUID().replaceAll('-','').slice(0,6).toUpperCase(),connection:{...handoff.connection,serverId:secondOwnerId}};
  const redis=new Redis(process.env.REDIS_URL??'redis://redis:6379');
  const results=[];
  const backend=createServer(async(req,res)=>{const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=JSON.parse(Buffer.concat(chunks).toString()||'{}');
    if(req.headers['x-game-internal-secret']!==secret){res.writeHead(403);res.end();return;}
    if(req.url==='/api/internal/game/result'){results.push(body);res.writeHead(200,{'content-type':'application/json'});res.end('{"ok":true}');return;}
    if(req.url==='/api/internal/game/admit'&&[sessionId,secondSessionId,paperSessionId,chessSessionId,tankSessionId,remoteSessionId].includes(body.sessionId)){const userId=req.headers.authorization==='Bearer token-a'?'player-a':req.headers.authorization==='Bearer token-b'?'player-b':null;
      if(!userId){res.writeHead(401);res.end();return;}res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({userId,handoff:body.sessionId===sessionId?handoff:body.sessionId===secondSessionId?secondHandoff:body.sessionId===paperSessionId?paperHandoff:body.sessionId===chessSessionId?chessHandoff:body.sessionId===tankSessionId?tankHandoff:remoteHandoff}));return;}
    res.writeHead(404);res.end();});
  await new Promise(resolve=>backend.listen(0,'127.0.0.1',resolve));const backendPort=backend.address().port;
  const port=32000+Math.floor(Math.random()*1000);let child,secondChild;const sockets=[];
  try{
    child=spawn(process.execPath,['dist/index.js'],{env:{...process.env,PORT:String(port),GAME_SERVER_ID:id,GAME_ROOM_CAPACITY:'8',GAME_SOCKET_PATH:'/game/socket.io',GAME_INTERNAL_SECRET:secret,BACKEND_INTERNAL_URL:`http://127.0.0.1:${backendPort}`},stdio:'ignore'});
    for(let i=0;i<60;i++){try{if((await fetch(`http://127.0.0.1:${port}/health`)).ok)break;}catch{}await new Promise(resolve=>setTimeout(resolve,100));}
    const rawInstance=await redis.get(`gameserver:instance:${id}`);assert.ok(rawInstance,'test game server did not register');const instance=JSON.parse(rawInstance);const owner=`${id}:${instance.bootId}`;
    for(const matchId of [sessionId,secondSessionId,paperSessionId,chessSessionId,tankSessionId])await redis.set(`game:session:${matchId}:owner`,owner,'EX',30);
    secondChild=spawn(process.execPath,['dist/index.js'],{env:{...process.env,PORT:String(port+1),GAME_SERVER_ID:secondOwnerId,GAME_ROOM_CAPACITY:'8',GAME_SOCKET_PATH:'/game/socket.io',GAME_INTERNAL_SECRET:secret,BACKEND_INTERNAL_URL:`http://127.0.0.1:${backendPort}`},stdio:'ignore'});
    for(let i=0;i<60;i++){try{if((await fetch(`http://127.0.0.1:${port+1}/health`)).ok)break;}catch{}await new Promise(resolve=>setTimeout(resolve,100));}
    const remoteRaw=await redis.get(`gameserver:instance:${secondOwnerId}`);assert.ok(remoteRaw,'second game server did not register');await redis.set(`game:session:${remoteSessionId}:owner`,`${secondOwnerId}:${JSON.parse(remoteRaw).bootId}`,'EX',30);
    async function connect(token,matchId=sessionId,serverPort=port){const ws=new WebSocket(`ws://127.0.0.1:${serverPort}/game/socket.io/?EIO=4&transport=websocket`);sockets.push(ws);const events=[];
      ws.onmessage=event=>{const packet=String(event.data);if(packet.startsWith('0'))ws.send(`40${JSON.stringify({token,sessionId:matchId})}`);else if(packet.startsWith('42'))events.push(JSON.parse(packet.slice(2)));else if(packet==='2')ws.send('3');};
      await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});events.socket=ws;return events;}
    const a=await connect('token-a'),b=await connect('token-b');
    for(let i=0;i<40&&(!a.some(event=>event[0]==='game:snapshot')||!b.some(event=>event[0]==='game:snapshot'));i++)await new Promise(resolve=>setTimeout(resolve,100));
    assert.ok(a.some(event=>event[0]==='game:snapshot'));
    assert.ok(b.some(event=>event[0]==='game:snapshot'));
    assert.equal(a.find(event=>event[0]==='game:snapshot')[1].snakes.length,2);
    const second=await connect('token-a',secondSessionId);for(let i=0;i<30&&!second.some(event=>event[0]==='game:snapshot');i++)await new Promise(resolve=>setTimeout(resolve,100));
    assert.ok(second.some(event=>event[0]==='game:snapshot'));
    const paper=await connect('token-b',paperSessionId);for(let i=0;i<30&&!paper.some(event=>event[0]==='game:snapshot');i++)await new Promise(resolve=>setTimeout(resolve,100));
    const paperSnapshot=paper.find(event=>event[0]==='game:snapshot')?.[1];assert.equal(paperSnapshot.gameId,'paperio');assert.equal(paperSnapshot.full,true);assert.ok(paperSnapshot.chunks.length>0);
    const white=await connect('token-a',chessSessionId),black=await connect('token-b',chessSessionId);for(let i=0;i<30&&(!white.some(event=>event[0]==='game:snapshot')||!black.some(event=>event[0]==='game:snapshot'));i++)await new Promise(resolve=>setTimeout(resolve,100));
    assert.equal(white.find(event=>event[0]==='game:snapshot')?.[1].gameId,'chess');
    const move=async(events,seq,from,to,count)=>{events.socket.send(`42${JSON.stringify(['game:input',{seq,from,to}])}`);for(let i=0;i<30&&!white.some(event=>event[0]==='game:snapshot'&&event[1].moves?.length===count);i++)await new Promise(resolve=>setTimeout(resolve,30));};
    await move(white,1,'f2','f3',1);await move(black,1,'e7','e5',2);await move(white,2,'g2','g4',3);await move(black,2,'d8','h4',4);
    for(let i=0;i<30&&!white.some(event=>event[0]==='game:ended');i++)await new Promise(resolve=>setTimeout(resolve,100));
    assert.equal(white.find(event=>event[0]==='game:ended')?.[1].players.find(player=>player.userId==='player-b').winner,true);
    assert.equal(white.find(event=>event[0]==='game:ended')?.[1].persisted,true);assert.equal(results.some(result=>result.sessionId===chessSessionId),true);
    assert.equal(await redis.exists(`game:pending-result:${chessSessionId}`),0);
    const tank=await connect('token-a',tankSessionId);await connect('token-b',tankSessionId);for(let i=0;i<40&&!tank.some(event=>event[0]==='game:snapshot'&&event[1].phase==='playing');i++)await new Promise(resolve=>setTimeout(resolve,100));
    const initialTank=tank.find(event=>event[0]==='game:snapshot'&&event[1].phase==='playing')?.[1];assert.equal(initialTank.gameId,'tankwars');
    tank.socket.send(`42${JSON.stringify(['game:input',{seq:1,tankAction:'press'}])}`);
    for(let i=0;i<30&&!tank.some(event=>event[0]==='game:snapshot'&&event[1].players?.find(player=>player.id==='player-a')?.ammo===2);i++)await new Promise(resolve=>setTimeout(resolve,100));
    assert.ok(tank.some(event=>event[0]==='game:snapshot'&&event[1].players?.find(player=>player.id==='player-a')?.ammo===2));
    assert.equal((await (await fetch(`http://127.0.0.1:${port}/health`)).json()).rooms,4);
    const remote=await connect('token-a',remoteSessionId,port+1);for(let i=0;i<30&&!remote.some(event=>event[0]==='game:snapshot');i++)await new Promise(resolve=>setTimeout(resolve,100));assert.ok(remote.some(event=>event[0]==='game:snapshot'));
    assert.equal((await (await fetch(`http://127.0.0.1:${port+1}/health`)).json()).rooms,1);
    const wrong=await connect('token-a',remoteSessionId,port);await new Promise(resolve=>setTimeout(resolve,150));assert.equal(wrong.some(event=>event[0]==='game:snapshot'),false);
    await redis.set(`game:session:${sessionId}:owner`,'other-owner','EX',30);
    const denied=await connect('token-a');await new Promise(resolve=>setTimeout(resolve,300));assert.equal(denied.some(event=>event[0]==='game:snapshot'),false);
    const closed = [remote.socket, tank.socket].map(socket => new Promise(resolve => {
      if (socket.readyState === WebSocket.CLOSED) resolve();
      else socket.onclose = resolve;
    }));
    await redis.publish('guild:sessions-revoked', 'player-a');
    await Promise.all(closed);
    const drained = new Promise(resolve => secondChild.once('exit', resolve));
    secondChild.kill('SIGTERM');
    assert.equal(await drained, 0);
    assert.equal(await redis.exists(`gameserver:instance:${secondOwnerId}`), 0);
  }finally{for(const ws of sockets)ws.close();child?.kill('SIGKILL');secondChild?.kill('SIGKILL');backend.close();await redis.del(`game:session:${sessionId}:owner`,`game:session:${secondSessionId}:owner`,`game:session:${paperSessionId}:owner`,`game:session:${chessSessionId}:owner`,`game:session:${tankSessionId}:owner`,`game:session:${remoteSessionId}:owner`,`game:pending-result:${chessSessionId}`,`gameserver:instance:${id}`,`gameserver:instance:${secondOwnerId}`);redis.disconnect();}
});
