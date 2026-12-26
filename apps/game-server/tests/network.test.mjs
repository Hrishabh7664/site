import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';

test('two clients receive server snapshots and cannot join another owner', {skip:!process.env.TEST_NETWORK,timeout:20000},async()=>{
  const sessionId=randomUUID(),code='TST123',secret='network-test-secret-that-is-long-enough',id='test-'+randomUUID();
  const handoff={sessionId,gameId:'slither',roomCode:code,hostId:'player-a',connection:{mode:'server_authoritative',serverId:id,socketPath:'/game/socket.io'},players:[{id:'player-a',username:'a',displayName:'A'},{id:'player-b',username:'b',displayName:'B'}],config:{map:'Arena 1',mode:'ffa',maxPlayers:2,durationSeconds:8}};
  const secondSessionId=randomUUID(),secondHandoff={...handoff,sessionId:secondSessionId,roomCode:'TST124'};
  const paperSessionId=randomUUID(),paperHandoff={...handoff,sessionId:paperSessionId,gameId:'paperio',roomCode:'TST125',config:{...handoff.config,map:'Campus'}};
  const redis=new Redis(process.env.REDIS_URL??'redis://redis:6379');
  const backend=createServer(async(req,res)=>{const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=JSON.parse(Buffer.concat(chunks).toString()||'{}');
    if(req.headers['x-game-internal-secret']!==secret){res.writeHead(403);res.end();return;}
    if(req.url==='/api/internal/game/admit'&&[sessionId,secondSessionId,paperSessionId].includes(body.sessionId)){const userId=req.headers.authorization==='Bearer token-a'?'player-a':req.headers.authorization==='Bearer token-b'?'player-b':null;
      if(!userId){res.writeHead(401);res.end();return;}res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({userId,handoff:body.sessionId===sessionId?handoff:body.sessionId===secondSessionId?secondHandoff:paperHandoff}));return;}
    res.writeHead(404);res.end();});
  await new Promise(resolve=>backend.listen(0,'127.0.0.1',resolve));const backendPort=backend.address().port;
  const port=32000+Math.floor(Math.random()*1000);let child;const sockets=[];
  try{
    await redis.set(`game:session:${sessionId}:owner`,id,'EX',30);
    await redis.set(`game:session:${secondSessionId}:owner`,id,'EX',30);
    await redis.set(`game:session:${paperSessionId}:owner`,id,'EX',30);
    child=spawn(process.execPath,['dist/index.js'],{env:{...process.env,PORT:String(port),GAME_SERVER_ID:id,GAME_INTERNAL_SECRET:secret,BACKEND_INTERNAL_URL:`http://127.0.0.1:${backendPort}`},stdio:'ignore'});
    for(let i=0;i<60;i++){try{if((await fetch(`http://127.0.0.1:${port}/health`)).ok)break;}catch{}await new Promise(resolve=>setTimeout(resolve,100));}
    async function connect(token,matchId=sessionId){const ws=new WebSocket(`ws://127.0.0.1:${port}/game/socket.io/?EIO=4&transport=websocket`);sockets.push(ws);const events=[];
      ws.onmessage=event=>{const packet=String(event.data);if(packet.startsWith('0'))ws.send(`40${JSON.stringify({token,sessionId:matchId})}`);else if(packet.startsWith('42'))events.push(JSON.parse(packet.slice(2)));else if(packet==='2')ws.send('3');};
      await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});return events;}
    const a=await connect('token-a'),b=await connect('token-b');
    for(let i=0;i<40&&(!a.some(event=>event[0]==='game:snapshot')||!b.some(event=>event[0]==='game:snapshot'));i++)await new Promise(resolve=>setTimeout(resolve,100));
    assert.ok(a.some(event=>event[0]==='game:snapshot'));
    assert.ok(b.some(event=>event[0]==='game:snapshot'));
    assert.equal(a.find(event=>event[0]==='game:snapshot')[1].snakes.length,2);
    const second=await connect('token-a',secondSessionId);for(let i=0;i<30&&!second.some(event=>event[0]==='game:snapshot');i++)await new Promise(resolve=>setTimeout(resolve,100));
    assert.ok(second.some(event=>event[0]==='game:snapshot'));
    const paper=await connect('token-b',paperSessionId);for(let i=0;i<30&&!paper.some(event=>event[0]==='game:snapshot');i++)await new Promise(resolve=>setTimeout(resolve,100));
    const paperSnapshot=paper.find(event=>event[0]==='game:snapshot')?.[1];assert.equal(paperSnapshot.gameId,'paperio');assert.equal(paperSnapshot.full,true);assert.ok(paperSnapshot.chunks.length>0);
    assert.equal((await (await fetch(`http://127.0.0.1:${port}/health`)).json()).rooms,3);
    await redis.set(`game:session:${sessionId}:owner`,'other-owner','EX',30);
    const denied=await connect('token-a');await new Promise(resolve=>setTimeout(resolve,300));assert.equal(denied.some(event=>event[0]==='game:snapshot'),false);
  }finally{for(const ws of sockets)ws.close();child?.kill();backend.close();await redis.del(`game:session:${sessionId}:owner`,`game:session:${secondSessionId}:owner`,`game:session:${paperSessionId}:owner`,`gameserver:instance:${id}`);redis.disconnect();}
});
