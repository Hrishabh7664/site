import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpus, totalmem } from 'node:os';
import { readFile } from 'node:fs/promises';
import { Redis } from 'ioredis';

const gameId=process.env.LOAD_GAME??'slither',roomCount=Number(process.env.LOAD_ROOMS??1),playersPerRoom=40,durationMs=Number(process.env.LOAD_DURATION_MS??4000);
if(!['slither','paperio'].includes(gameId)||!Number.isInteger(roomCount)||roomCount<1||roomCount>20)throw new Error('Use LOAD_GAME=slither|paperio and LOAD_ROOMS=1..20');
const id='load-'+randomUUID().slice(0,16),secret='load-test-secret-with-at-least-thirty-two-characters',port=Number(process.env.LOAD_PORT??33000+Math.floor(Math.random()*1000)),redis=new Redis(process.env.REDIS_URL??'redis://redis:6379');
const handoffs=[],tokens=new Map(),clients=[],latencies=[];let receivedBytes=0,snapshotCount=0,connectErrors=0,child,inputTimer;
const apiBase = process.env.LOAD_API_BASE;
const feedToken = process.env.LOAD_API_TOKEN;
const probePath = feedToken ? '/api/posts?sort=recent&limit=20' : '/api/games';
async function sampleApi(durationMs) {
  const timings = [];
  let failures = 0;
  if (!apiBase) return { samples: 0, failures, p95Ms: 0 };
  const deadline = Date.now() + durationMs;
  do {
    const started = performance.now();
    try {
      const response = await fetch(new URL(probePath, apiBase), {
        headers: feedToken ? { authorization: `Bearer ${feedToken}` } : {},
        signal: AbortSignal.timeout(2000),
      });
      await response.arrayBuffer();
      if (response.ok) timings.push(performance.now() - started);
      else failures++;
    } catch {
      failures++;
    }
    const pause = Math.min(Math.max(0, 100 - (performance.now() - started)), Math.max(0, deadline - Date.now()));
    if (pause) await new Promise(resolve => setTimeout(resolve, pause));
  } while (Date.now() < deadline);
  return { samples: timings.length, failures, p95Ms: percentile(timings, .95) };
}
const percentile=(values,p)=>{if(!values.length)return 0;const sorted=[...values].sort((a,b)=>a-b);return Math.round((sorted[Math.ceil(sorted.length*p)-1]??0)*100)/100;};
async function cgroup(path){try{return(await readFile(path,'utf8')).trim();}catch{return 'unavailable';}}
for(let room=0;room<roomCount;room++){const sessionId=randomUUID(),roomCode=randomUUID().replaceAll('-','').slice(0,6).toUpperCase();const players=Array.from({length:playersPerRoom},(_,index)=>({id:randomUUID(),username:`load${room}_${index}`,displayName:`Player ${index}`}));
  const handoff={sessionId,gameId,roomCode,hostId:players[0].id,connection:{mode:'server_authoritative',serverId:id,socketPath:'/game/socket.io'},players,config:{map:gameId==='slither'?'Arena 1':'Campus',mode:'ffa',maxPlayers:40,durationSeconds:90}};handoffs.push(handoff);
  players.forEach((player,index)=>tokens.set(`${sessionId}:${index}`,{player,handoff,index}));}
const backend=createServer(async(req,res)=>{const chunks=[];for await(const chunk of req)chunks.push(chunk);let body={};try{body=JSON.parse(Buffer.concat(chunks).toString()||'{}');}catch{}
  if(req.headers['x-game-internal-secret']!==secret){res.writeHead(403);res.end();return;}
  if(req.url==='/api/internal/game/admit'){const token=String(req.headers.authorization??'').replace(/^Bearer /,''),entry=tokens.get(token);if(!entry||entry.handoff.sessionId!==body.sessionId){res.writeHead(401);res.end();return;}res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({userId:entry.player.id,handoff:entry.handoff}));return;}
  if(req.url==='/api/internal/game/result'){res.writeHead(200,{'content-type':'application/json'});res.end('{"ok":true}');return;}res.writeHead(404);res.end();});
await new Promise(resolve=>backend.listen(0,'127.0.0.1',resolve));
const backendPort=backend.address().port;
async function connect(token,sessionId,index){return new Promise((resolve,reject)=>{const ws=new WebSocket(`ws://127.0.0.1:${port}/game/socket.io/?EIO=4&transport=websocket`);const client={ws,token,sessionId,index,seq:0,snapshots:0,closed:false};clients.push(client);const timer=setTimeout(()=>{ws.close();reject(new Error('connection timeout'));},12000);
  ws.onmessage=event=>{const packet=String(event.data);receivedBytes+=Buffer.byteLength(packet);if(packet.startsWith('0'))ws.send(`40${JSON.stringify({token,sessionId})}`);else if(packet.startsWith('42')){const value=JSON.parse(packet.slice(2));if(value[0]==='game:snapshot'){snapshotCount++;client.snapshots++;if(gameId==='slither'){const entry=tokens.get(token);const snake=value[1].snakes.find(item=>item[0]===entry.player.id);if(snake)client.head=snake[3];client.alive=value[1].totalAlive;}if(typeof value[1].serverTime==='number'&&latencies.length<200000)latencies.push(Math.max(0,Date.now()-value[1].serverTime));if(client.snapshots===1){clearTimeout(timer);resolve(client);}}}else if(packet==='2')ws.send('3');};
  ws.onerror=()=>{connectErrors++;if(client.snapshots===0){clearTimeout(timer);reject(new Error('socket error'));}};
  ws.onclose=()=>{client.closed=true;if(client.snapshots===0){clearTimeout(timer);reject(new Error('socket closed'));}};
});}
async function metrics(){return await(await fetch(`http://127.0.0.1:${port}/metrics`)).json();}
function steeringAngle(client){
  if(gameId!=='slither'||!client.head)return 2*Math.PI*client.index/playersPerRoom;
  const x=client.head[0]-1300,y=client.head[1]-900;
  const radius=Math.hypot(x,y),outward=Math.atan2(y,x);
  if(radius<=450)return outward;
  const correction=Math.max(-0.45,Math.min(0.45,(radius-520)/140));
  return outward+Math.PI/2+correction;
}
try{
  const apiBaseline = await sampleApi(3000);
  const childEnv = { ...process.env };
  delete childEnv.LOAD_API_TOKEN;
  child=spawn(process.execPath,['dist/index.js'],{env:{...childEnv,PORT:String(port),GAME_SERVER_ID:id,GAME_SOCKET_PATH:'/game/socket.io',GAME_ROOM_CAPACITY:String(roomCount),GAME_INTERNAL_SECRET:secret,BACKEND_INTERNAL_URL:`http://127.0.0.1:${backendPort}`},stdio:'ignore'});
  let healthy=false;for(let i=0;i<100;i++){try{if((await fetch(`http://127.0.0.1:${port}/health`)).ok){healthy=true;break;}}catch{}await new Promise(resolve=>setTimeout(resolve,100));}if(!healthy)throw new Error('game server did not start');
  const registration=JSON.parse(await redis.get(`gameserver:instance:${id}`));for(const handoff of handoffs)await redis.set(`game:session:${handoff.sessionId}:owner`,`${id}:${registration.bootId}`,'EX',120);
  const setupStart=Date.now();const settled=await Promise.allSettled([...tokens.entries()].map(([token,entry])=>connect(token,entry.handoff.sessionId,entry.index)));
  const connected=settled.filter(result=>result.status==='fulfilled').length;const setupMs=Date.now()-setupStart;if(connected!==roomCount*playersPerRoom)throw new Error(`connected ${connected}/${roomCount*playersPerRoom}`);
  inputTimer=setInterval(()=>{
    for(const client of clients){
      if(client.ws.readyState!==1)continue;
      const input={seq:++client.seq,angle:steeringAngle(client),boost:false,moveX:1,moveY:0};
      client.ws.send(`42${JSON.stringify(['game:input',input])}`);
    }
  },100);
  await new Promise(resolve=>setTimeout(resolve,1000));const before=await metrics();const bytesBefore=receivedBytes,snapshotsBefore=snapshotCount,latencyBefore=latencies.length,started=Date.now();
  const [, apiDuringLoad] = await Promise.all([new Promise(resolve=>setTimeout(resolve,durationMs)), sampleApi(durationMs)]);
  const elapsedMs=Date.now()-started,after=await metrics();clearInterval(inputTimer);
  let reconnect=false;const first=clients[0];first.ws.close();try{const again=await connect(first.token,first.sessionId,first.index);reconnect=again.snapshots>0;again.ws.close();}catch{}
  const roomsStillRunning=after.rooms,roomMetrics=after.roomMetrics;const ticks=roomMetrics.reduce((sum,room)=>sum+room.ticks,0),missedTicks=roomMetrics.reduce((sum,room)=>sum+room.missedTicks,0),snapshotBytes=roomMetrics.reduce((sum,room)=>sum+room.snapshotBytes,0),snapshotSent=roomMetrics.reduce((sum,room)=>sum+room.snapshotCount,0);
  const cpuMs=(after.cpuMicroseconds.user+after.cpuMicroseconds.system-before.cpuMicroseconds.user-before.cpuMicroseconds.system)/1000;
  const result={gameId,roomsRequested:roomCount,playersRequested:roomCount*playersPerRoom,connected,roomsStillRunning,setupMs,measuredMs:elapsedMs,host:{cpuModel:cpus()[0]?.model,cpuCount:cpus().length,totalMemoryBytes:totalmem(),cgroupCpuMax:await cgroup('/sys/fs/cgroup/cpu.max'),cgroupMemoryMax:await cgroup('/sys/fs/cgroup/memory.max')},cpuPercentOfOneCore:Math.round(cpuMs/elapsedMs*10000)/100,rssMiB:Math.round(after.rssBytes/1048576),eventLoopLagP99Ms:Math.round(after.eventLoopLagP99Ms*100)/100,ticks,missedTicks,maxTickMs:Math.round(Math.max(0,...roomMetrics.map(room=>room.maxTickMs))*100)/100,tickP95Ms:Math.round(Math.max(0,...roomMetrics.map(room=>room.tickP95Ms))*100)/100,meanTickMs:Math.round(roomMetrics.reduce((sum,room)=>sum+room.sumTickMs,0)/Math.max(1,ticks)*100)/100,snapshotSent,meanSnapshotBytes:Math.round(snapshotBytes/Math.max(1,snapshotSent)),maxSnapshotBytes:Math.max(0,...roomMetrics.map(room=>room.maxSnapshotBytes)),receivedMiB:Math.round((receivedBytes-bytesBefore)/1048576*100)/100,bandwidthMbps:Math.round((receivedBytes-bytesBefore)*8/elapsedMs/1000*100)/100,clientSnapshots:snapshotCount-snapshotsBefore,latencyP50Ms:percentile(latencies.slice(latencyBefore),.5),latencyP95Ms:percentile(latencies.slice(latencyBefore),.95),reconnect,connectErrors,...(gameId==='slither'?{lastObservedAlive:first.alive}:{})};
  console.log(JSON.stringify({ ...result, probePath, apiBaseline, apiDuringLoad }));if(roomsStillRunning!==roomCount||missedTicks>ticks*.05||!reconnect||apiDuringLoad.failures>0)process.exitCode=1;
}catch(error){console.error(JSON.stringify({gameId,roomsRequested:roomCount,error:error.message}));process.exitCode=1;
}finally{clearInterval(inputTimer);for(const client of clients)client.ws.close();child?.kill('SIGKILL');backend.close();await redis.del(`gameserver:instance:${id}`,...handoffs.flatMap(handoff=>[`game:session:${handoff.sessionId}:owner`,`game:pending-result:${handoff.sessionId}`]));redis.disconnect();}
