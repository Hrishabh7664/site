import { createServer } from "node:http";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { Server } from "socket.io";
import { RoomRuntime, type Factory } from "./runtime.js";
import type { Handoff } from "./contracts.js";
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
if(!Number.isInteger(capacity)||capacity<1)throw new Error("GAME_ROOM_CAPACITY must be positive");
if(!/^[a-z0-9-]{1,30}$/.test(id))throw new Error("GAME_SERVER_ID must be a short URL-safe identifier");
const redis=new Redis(process.env.REDIS_URL??"redis://redis:6379");
const revocations=redis.duplicate();
const rooms=new Map<string,RoomRuntime>();
const presenceKey=`game:presence:${id}`;
async function publishPresence(){await redis.set(presenceKey,JSON.stringify({bootId,rooms:[...rooms.values()].map(room=>({gameId:room.handoff.gameId,userIds:[...room.connected.keys()]}))}),'EX',15);}
let draining=false;
const loopDelay=monitorEventLoopDelay({resolution:10});loopDelay.enable();
type PendingResult={serverId:string;result:{sessionId:string;gameId:string;roomCode:string;startedAt:string;endedAt:string;status:"completed";players:Array<{userId:string;score:number;rank:number;winner:boolean}>}};
async function deliverResult(pending:PendingResult){try{const response=await fetch(`${backend}/api/internal/game/result`,{method:"POST",headers:{"content-type":"application/json","x-game-internal-secret":secret!,"x-game-server-id":pending.serverId},body:JSON.stringify(pending.result),signal:AbortSignal.timeout(5000)});if(!response.ok)return false;await redis.del(`game:pending-result:${pending.result.sessionId}`);return true;}catch{return false;}}
const http=createServer((req,res)=>{if(req.url==="/health"){res.writeHead(redis.status==="ready"?200:503,{"content-type":"application/json"});res.end(JSON.stringify({ok:redis.status==="ready",id,rooms:rooms.size,capacity,draining}));return;}
  if(req.url==="/metrics"){res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify({id,rooms:rooms.size,rssBytes:process.memoryUsage().rss,cpuMicroseconds:process.cpuUsage(),eventLoopLagP99Ms:loopDelay.percentile(99)/1e6,eventLoopUtilization:performance.eventLoopUtilization().utilization,roomMetrics:[...rooms].map(([sessionId,room])=>({sessionId,players:room.connected.size,...room.metrics,tickP95Ms:room.tickP95()}))}));return;}res.writeHead(404);res.end();});
const io=new Server(http,{path:socketPath,transports:["websocket"],maxHttpBufferSize:2048,pingInterval:15000,pingTimeout:10000});
revocations.on('message',(_channel,userId)=>io.in(`user:${userId}`).disconnectSockets(true));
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
io.on("connection",async socket=>{const {userId,handoff}=socket.data.admission as Admission;let room=rooms.get(handoff.sessionId);
  if(!room){const factory=factories.get(handoff.gameId);if(!factory){socket.disconnect(true);return;}
    if(rooms.size>=capacity){socket.disconnect(true);return;}
    room=new RoomRuntime(handoff,factory,(uid,event,data)=>io.to(`game:${handoff.sessionId}:${uid}`).emit(event,data),async finished=>{
      const players=finished.simulation.result();const result={sessionId:handoff.sessionId,gameId:handoff.gameId,roomCode:handoff.roomCode,startedAt:finished.startedAt,endedAt:new Date().toISOString(),status:"completed" as const,players};
      const pending={serverId:id,result};await redis.set(`game:pending-result:${handoff.sessionId}`,JSON.stringify(pending),"EX",86400);
      const persisted=await deliverResult(pending);
      io.to(`game:${handoff.sessionId}`).emit("game:ended",{...result,persisted});rooms.delete(handoff.sessionId);await publishPresence().catch(()=>{});await redis.multi().del(`game:session:${handoff.sessionId}:owner`,`game:handoff:${handoff.sessionId}`,`room:${handoff.roomCode}`,`room:${handoff.roomCode}:members`).zrem(`gameserver:instance:${id}:rooms`,handoff.sessionId).exec();
      for(const player of handoff.players)await redis.eval("if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0",1,`userRoom:${player.id}`,handoff.roomCode);
    });rooms.set(handoff.sessionId,room);room.start();}
  socket.join(`game:${handoff.sessionId}`);socket.join(`game:${handoff.sessionId}:${userId}`);room.join(userId,socket.id);void publishPresence().catch(()=>{});
  socket.join(`user:${userId}`);
  void redis.exists(`account:deleted:${userId}`).then(deleted=>{if(deleted)socket.disconnect(true);}).catch(()=>socket.disconnect(true));
  socket.on("game:input",(value:unknown)=>room?.input(userId,value));
  socket.on("disconnect",()=>{room?.leave(userId,socket.id);void publishPresence().catch(()=>{});});
});
const heartbeatScript=`local raw=redis.call('GET',KEYS[1]); if raw and cjson.decode(raw).bootId~=ARGV[1] then return 0 end; redis.call('SET',KEYS[1],ARGV[2],'EX',15); return 1`;
const heartbeat=async()=>{const claimed=await redis.eval(heartbeatScript,1,`gameserver:instance:${id}`,bootId,JSON.stringify({id,bootId,capacity,rooms:rooms.size,draining,updatedAt:Date.now()}));if(claimed!==1)throw new Error("Duplicate game server identity");await publishPresence();};
await redis.ping();await revocations.subscribe('guild:account-deleted');for(let attempt=0;attempt<20;attempt++){try{await heartbeat();break;}catch(error){if(attempt===19)throw error;await new Promise(resolve=>setTimeout(resolve,1000));}}
const timer=setInterval(()=>{void heartbeat().catch(()=>{draining=true;});},5000);
const resultRetry=setInterval(()=>{void (async()=>{let cursor="0",processed=0;do{const [next,keys]=await redis.scan(cursor,"MATCH","game:pending-result:*","COUNT",25);cursor=next;for(const key of keys){const raw=await redis.get(key);if(raw)await deliverResult(JSON.parse(raw) as PendingResult);if(++processed>=50)return;}}while(cursor!=="0");})().catch(()=>{});},5000);
http.listen(port,"0.0.0.0");
const shutdown=()=>{clearInterval(timer);clearInterval(resultRetry);io.close();http.close();revocations.disconnect();void redis.eval("local raw=redis.call('GET',KEYS[1]); if raw and cjson.decode(raw).bootId==ARGV[1] then return redis.call('DEL',KEYS[1],KEYS[2]) end return 0",2,`gameserver:instance:${id}`,presenceKey,bootId).finally(()=>{redis.disconnect();process.exit(0);});};
for(const signal of ["SIGTERM","SIGINT"] as const)process.on(signal,()=>{if(draining)return;draining=true;void heartbeat().catch(()=>{});if(rooms.size===0){shutdown();return;}const deadline=Date.now()+30000;const check=setInterval(()=>{if(rooms.size===0||Date.now()>=deadline){clearInterval(check);shutdown();}},1000);});
