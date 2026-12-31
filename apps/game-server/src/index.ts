import { createServer } from "node:http";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { Redis } from "ioredis";
import { Server } from "socket.io";
import { RoomRuntime, type Factory, type RoomEnd } from "./runtime.js";
import type { Handoff, MatchResult } from "./contracts.js";
import { SlitherSimulation } from "./slither/index.js";
import { PaperSimulation } from "./paper/index.js";
import { ChessSimulation } from "./chess/index.js";
import { TanksSimulation } from "./tanks/index.js";

const id=process.env.GAME_SERVER_ID??randomUUID();
const bootId=randomUUID();
const socketPath=process.env.GAME_SOCKET_PATH??`/game/${id}/socket.io`;
const port=Number(process.env.PORT??3100);
const capacity=Number(process.env.GAME_ROOM_CAPACITY??3);
const backend=process.env.BACKEND_INTERNAL_URL??"http://server:3000";
const secret=process.env.GAME_INTERNAL_SECRET;
if(!secret||secret.length<32)throw new Error("GAME_INTERNAL_SECRET must contain at least 32 characters");
const production = process.env.NODE_ENV === "production";
const publicUrl = URL.parse(process.env.PUBLIC_URL ?? "");
if (production && (!publicUrl || publicUrl.protocol !== "https:" || publicUrl.username ||
    publicUrl.password || publicUrl.pathname !== "/" || publicUrl.search || publicUrl.hash ||
    !process.env.REDIS_URL || !process.env.BACKEND_INTERNAL_URL ||
    /^(development|local[-_]|change[-_]?me|replace[-_])/i.test(secret))) {
  throw new Error("Production game servers require an HTTPS PUBLIC_URL, managed service URLs and a production secret");
}
const secretBytes = Buffer.from(secret);
function metricsAllowed(value: string | string[] | undefined) {
  if (!production) return true;
  if (typeof value !== "string") return false;
  const supplied = Buffer.from(value);
  return supplied.length === secretBytes.length && timingSafeEqual(supplied, secretBytes);
}
if(!Number.isInteger(capacity)||capacity<1)throw new Error("GAME_ROOM_CAPACITY must be positive");
if(!/^[a-z0-9-]{1,30}$/.test(id))throw new Error("GAME_SERVER_ID must be a short URL-safe identifier");
const redis=new Redis(process.env.REDIS_URL??"redis://redis:6379");
const revocations=redis.duplicate();
const rooms=new Map<string,RoomRuntime>();
const presenceKey=`game:presence:${id}`;
async function publishPresence(){await redis.set(presenceKey,JSON.stringify({bootId,rooms:[...rooms.values()].filter(room=>!room.closed).map(room=>({gameId:room.handoff.gameId,userIds:[...room.connected.keys()]}))}),'EX',15);}
let draining=false;
const loopDelay=monitorEventLoopDelay({resolution:10});loopDelay.enable();
type PendingResult={serverId:string;result:Omit<MatchResult,'status'>&{status:RoomEnd}};
async function deliverResult(pending:PendingResult){
  try{
    const response=await fetch(`${backend}/api/internal/game/result`,{method:"POST",headers:{"content-type":"application/json","x-game-internal-secret":secret!,"x-game-server-id":pending.serverId},body:JSON.stringify(pending.result),signal:AbortSignal.timeout(5000)});
    if(response.ok||response.status===409)await redis.del(`game:pending-result:${pending.result.sessionId}`);
    return response.ok;
  }catch{return false;}
}
const http=createServer((req,res)=>{if(req.url==="/health"){res.writeHead(redis.status==="ready"?200:503,{"content-type":"application/json"});res.end(JSON.stringify({ok:redis.status==="ready",id,rooms:rooms.size,capacity,draining}));return;}
  if(req.url==="/metrics"){if(!metricsAllowed(req.headers["x-game-internal-secret"])){res.writeHead(403);res.end();return;}res.writeHead(200,{"content-type":"application/json","cache-control":"no-store"});res.end(JSON.stringify({id,rooms:rooms.size,rssBytes:process.memoryUsage().rss,cpuMicroseconds:process.cpuUsage(),eventLoopLagP99Ms:loopDelay.percentile(99)/1e6,eventLoopUtilization:performance.eventLoopUtilization().utilization,roomMetrics:[...rooms].map(([sessionId,room])=>({sessionId,players:room.connected.size,...room.metrics,tickP95Ms:room.tickP95()}))}));return;}res.writeHead(404);res.end();});
const io=new Server(http,{path:socketPath,transports:["websocket"],maxHttpBufferSize:2048,pingInterval:15000,pingTimeout:10000,
  allowRequest: (request, callback) => callback(null, !production || !request.headers.origin || request.headers.origin === publicUrl?.origin),
});
revocations.on('message',(channel,value)=>{
  if(channel==='guild:account-deleted'||channel==='guild:sessions-revoked'){io.in(`user:${value}`).disconnectSockets(true);return;}
  try{
    const {code,userId}=JSON.parse(value);
    for(const [sessionId,room] of rooms)if(room.handoff.roomCode===code)io.in(`game:${sessionId}:${userId}`).disconnectSockets(true);
  }catch{}
});
type Admission={userId:string;handoff:Handoff};
io.use(async(socket,next)=>{try{const token=socket.handshake.auth?.token,sessionId=socket.handshake.auth?.sessionId;
    if(typeof token!=="string"||typeof sessionId!=="string")throw new Error("unauthorized");
    const response=await fetch(`${backend}/api/internal/game/admit`,{method:"POST",headers:{"content-type":"application/json","x-game-internal-secret":secret,"authorization":`Bearer ${token}`},body:JSON.stringify({sessionId}),signal:AbortSignal.timeout(3000)});
    if(!response.ok)throw new Error("unauthorized");const admission=await response.json() as Admission;
    if(admission.handoff.connection.serverId!==id||admission.handoff.connection.socketPath!==socketPath)throw new Error("wrong owner");
    const owner=await redis.get(`game:session:${sessionId}:owner`);if(owner!==`${id}:${bootId}`)throw new Error("wrong owner");
    if(draining&&!rooms.has(sessionId))throw new Error("draining");
    if(!admission.handoff.players.some(p=>p.id===admission.userId))throw new Error("unauthorized");
    socket.data.admission=admission;next();
  }catch{next(new Error("game session unavailable"));}});

// Simulation registration is explicit. Unsupported games cannot start a room.
const factories=new Map<string,Factory>();
export function registerGame(gameId:string,factory:Factory){factories.set(gameId,factory);}
registerGame("slither",handoff=>new SlitherSimulation(handoff));
registerGame("paperio",handoff=>new PaperSimulation(handoff));
registerGame("chess",handoff=>new ChessSimulation(handoff));
registerGame("tankwars",handoff=>new TanksSimulation(handoff));

const releaseRoomScript=`
  if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end
  redis.call('SET',KEYS[2],ARGV[2],'EX',86400)
  redis.call('DEL',KEYS[1],KEYS[3])
  redis.call('ZREM',KEYS[6],ARGV[3])
  local raw=redis.call('GET',KEYS[4])
  if raw then
    local room=cjson.decode(raw)
    if room.sessionId==ARGV[3] then
      redis.call('DEL',KEYS[4],KEYS[5])
      redis.call('SREM','game:'..room.gameId..':rooms',room.code)
      redis.call('SREM','quickmatch:'..room.gameId,room.code)
      for _,p in ipairs(room.players) do
        local key='userRoom:'..p.id
        if redis.call('GET',key)==room.code then redis.call('DEL',key) end
      end
      redis.call('PUBLISH','guild:room-closed',ARGV[4])
    end
  end
  return 1
`;
const endings=new Map<string,PendingResult>();
const releasing=new Set<string>();
const closedUntil=new Map<string,number>();
async function releaseRoom(pending:PendingResult){
  const {sessionId,roomCode,gameId,status}=pending.result;
  if(releasing.has(sessionId))return;
  releasing.add(sessionId);
  try{
    const released=await redis.eval(releaseRoomScript,6,`game:session:${sessionId}:owner`,`game:pending-result:${sessionId}`,
      `game:handoff:${sessionId}`,`room:${roomCode}`,`room:${roomCode}:members`,`gameserver:instance:${id}:rooms`,
      `${id}:${bootId}`,JSON.stringify(pending),sessionId,JSON.stringify({code:roomCode,gameId,reason:status}));
    closedUntil.set(sessionId,Date.now()+30000);
    rooms.delete(sessionId);endings.delete(sessionId);
    await publishPresence().catch(()=>{});
    if(released===1){
      const persisted=await deliverResult(pending);
      io.to(`game:${sessionId}`).emit('game:ended',{...pending.result,persisted});
    }
  }finally{releasing.delete(sessionId);}
}
function getOrCreateRoom(handoff:Handoff){
  if(closedUntil.has(handoff.sessionId))return;
  const existing=rooms.get(handoff.sessionId);
  if(existing)return existing;
  const factory=factories.get(handoff.gameId);
  if(!factory||rooms.size>=capacity||draining)return;
  const {sessionId,gameId,roomCode}=handoff;
  const room=new RoomRuntime(handoff,factory,(uid,event,data)=>io.to(`game:${sessionId}:${uid}`).emit(event,data),async (finished,status)=>{
    const players=status==='completed'?finished.simulation.result():[];
    const pending={serverId:id,result:{sessionId,gameId,roomCode,startedAt:finished.startedAt,endedAt:new Date().toISOString(),status,players}};
    endings.set(sessionId,pending);
    await releaseRoom(pending);
  });
  rooms.set(sessionId,room);room.start();
  return room;
}
io.on("connection",socket=>{const {userId,handoff}=socket.data.admission as Admission;
  const room=getOrCreateRoom(handoff);
  if(!room||room.closed){socket.disconnect(true);return;}
  socket.join(`game:${handoff.sessionId}`);socket.join(`game:${handoff.sessionId}:${userId}`);
  room.join(userId,socket.id);void publishPresence().catch(()=>{});
  socket.join(`user:${userId}`);
  void redis.exists(`account:deleted:${userId}`).then(deleted=>{if(deleted)socket.disconnect(true);}).catch(()=>socket.disconnect(true));
  socket.on("game:input",(value:unknown)=>room?.input(userId,value,socket.id));
  socket.on("disconnect",()=>{room?.leave(userId,socket.id);void publishPresence().catch(()=>{});});
});
const heartbeatScript=`local raw=redis.call('GET',KEYS[1]); if raw and cjson.decode(raw).bootId~=ARGV[1] then return 0 end; redis.call('SET',KEYS[1],ARGV[2],'EX',15); return 1`;
const heartbeat=async()=>{const claimed=await redis.eval(heartbeatScript,1,`gameserver:instance:${id}`,bootId,JSON.stringify({id,bootId,capacity,rooms:rooms.size,draining,updatedAt:Date.now()}));if(claimed!==1)throw new Error("Duplicate game server identity");await publishPresence();};
await redis.ping();await revocations.subscribe('guild:account-deleted','guild:sessions-revoked','guild:game-leave');for(let attempt=0;attempt<20;attempt++){try{await heartbeat();break;}catch(error){if(attempt===19)throw error;await new Promise(resolve=>setTimeout(resolve,1000));}}
const timer=setInterval(()=>{void heartbeat().catch(()=>{draining=true;});},5000);
let discovering=false;
// Start the grace period even when a reserved match never receives a game socket.
const discoveryTimer=setInterval(()=>{
  if(discovering||draining)return;
  for(const [sessionId,expires] of closedUntil)if(expires<=Date.now())closedUntil.delete(sessionId);
  discovering=true;
  void (async()=>{
    const reserved=await redis.zrangebyscore(`gameserver:instance:${id}:rooms`,Date.now(),'+inf');
    for(const sessionId of reserved){
      if(rooms.has(sessionId))continue;
      const [owner,raw]=await redis.mget(`game:session:${sessionId}:owner`,`game:handoff:${sessionId}`);
      if(owner===`${id}:${bootId}`&&raw)getOrCreateRoom(JSON.parse(raw) as Handoff);
    }
  })().catch(()=>{}).finally(()=>{discovering=false;});
},250);
const resultRetry=setInterval(()=>{void (async()=>{
  for(const pending of endings.values())await releaseRoom(pending);
  let cursor="0",processed=0;
  do{const [next,keys]=await redis.scan(cursor,"MATCH","game:pending-result:*","COUNT",25);cursor=next;
    for(const key of keys){const raw=await redis.get(key);if(raw)await deliverResult(JSON.parse(raw) as PendingResult);if(++processed>=50)return;}
  }while(cursor!=="0");
})().catch(()=>{});},5000);
http.listen(port,"0.0.0.0");
const shutdown=()=>{clearInterval(timer);clearInterval(resultRetry);clearInterval(discoveryTimer);for(const room of rooms.values())room.stop();io.close();http.close();revocations.disconnect();void redis.eval("local raw=redis.call('GET',KEYS[1]); if raw and cjson.decode(raw).bootId==ARGV[1] then return redis.call('DEL',KEYS[1],KEYS[2]) end return 0",2,`gameserver:instance:${id}`,presenceKey,bootId).finally(()=>{redis.disconnect();process.exit(0);});};
for(const signal of ["SIGTERM","SIGINT"] as const)process.on(signal,()=>{if(draining)return;draining=true;void heartbeat().catch(()=>{});if(rooms.size===0){shutdown();return;}const deadline=Date.now()+30000;const check=setInterval(()=>{if(rooms.size===0||Date.now()>=deadline){clearInterval(check);shutdown();}},1000);});
