import { createServer } from "node:http";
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
const port=Number(process.env.PORT??3100);
const capacity=Number(process.env.GAME_ROOM_CAPACITY??20);
const backend=process.env.BACKEND_INTERNAL_URL??"http://server:3000";
const secret=process.env.GAME_INTERNAL_SECRET;
if(!secret||secret.length<32)throw new Error("GAME_INTERNAL_SECRET must contain at least 32 characters");
if(!Number.isInteger(capacity)||capacity<1)throw new Error("GAME_ROOM_CAPACITY must be positive");
const redis=new Redis(process.env.REDIS_URL??"redis://redis:6379");
const rooms=new Map<string,RoomRuntime>();
const http=createServer((req,res)=>{if(req.url==="/health"){res.writeHead(redis.status==="ready"?200:503,{"content-type":"application/json"});res.end(JSON.stringify({ok:redis.status==="ready",id,rooms:rooms.size,capacity}));return;}res.writeHead(404);res.end();});
const io=new Server(http,{path:"/game/socket.io",transports:["websocket"],maxHttpBufferSize:2048,pingInterval:15000,pingTimeout:10000});
type Admission={userId:string;handoff:Handoff};
io.use(async(socket,next)=>{try{const token=socket.handshake.auth?.token,sessionId=socket.handshake.auth?.sessionId;
    if(typeof token!=="string"||typeof sessionId!=="string")throw new Error("unauthorized");
    const response=await fetch(`${backend}/api/internal/game/admit`,{method:"POST",headers:{"content-type":"application/json","x-game-internal-secret":secret,"authorization":`Bearer ${token}`},body:JSON.stringify({sessionId}),signal:AbortSignal.timeout(3000)});
    if(!response.ok)throw new Error("unauthorized");const admission=await response.json() as Admission;
    if(admission.handoff.connection.serverId!==id)throw new Error("wrong owner");
    const owner=await redis.get(`game:session:${sessionId}:owner`);if(owner!==id)throw new Error("wrong owner");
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
      const players=finished.simulation.result();const result={sessionId:handoff.sessionId,gameId:handoff.gameId,roomCode:handoff.roomCode,startedAt:finished.startedAt,endedAt:new Date().toISOString(),status:"completed",players};
      try{await fetch(`${backend}/api/internal/game/result`,{method:"POST",headers:{"content-type":"application/json","x-game-internal-secret":secret},body:JSON.stringify(result),signal:AbortSignal.timeout(5000)});}catch{/* Retry delivery is added with the results milestone. */}
      io.to(`game:${handoff.sessionId}`).emit("game:ended",result);rooms.delete(handoff.sessionId);await redis.multi().del(`game:session:${handoff.sessionId}:owner`,`game:handoff:${handoff.sessionId}`,`room:${handoff.roomCode}`,`room:${handoff.roomCode}:members`).zrem(`gameserver:instance:${id}:rooms`,handoff.sessionId).exec();
      for(const player of handoff.players)await redis.eval("if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0",1,`userRoom:${player.id}`,handoff.roomCode);
    });rooms.set(handoff.sessionId,room);room.start();}
  socket.join(`game:${handoff.sessionId}`);socket.join(`game:${handoff.sessionId}:${userId}`);room.join(userId,socket.id);
  socket.on("game:input",(value:unknown)=>room?.input(userId,value));
  socket.on("disconnect",()=>room?.leave(userId,socket.id));
});
const heartbeat=async()=>{await redis.set(`gameserver:instance:${id}`,JSON.stringify({id,capacity,rooms:rooms.size,updatedAt:Date.now()}),"EX",15);};
await redis.ping();await heartbeat();const timer=setInterval(()=>{void heartbeat().catch(()=>{});},5000);
http.listen(port,"0.0.0.0");
for(const signal of ["SIGTERM","SIGINT"] as const)process.on(signal,()=>{clearInterval(timer);io.close();http.close();void redis.del(`gameserver:instance:${id}`).finally(()=>{redis.disconnect();process.exit(0);});});
