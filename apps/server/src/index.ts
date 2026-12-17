import Fastify, { type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import { Server } from "socket.io";
import { z } from "zod";
import { pool, redis } from "./db/clients.js";
import { createRoom, getRoom, joinRoom, leaveRoom, leaveCurrent, listRooms, presenceSnapshot, quickMatch, setIO, setReady, startRoom, summary, gameList, type PlayerSummary } from "./services/roomService.js";
import { handleChessDisconnect, initMatchFromHandoff, registerChessHandlers, startChessClockTicker } from "./services/chessService.js";

const app=Fastify({logger:true});
const port=Number(process.env.PORT??3000); const secret=process.env.JWT_SECRET??"development-only-change-me";
await app.register(cors,{origin:true}); await app.register(jwt,{secret,sign:{expiresIn:"7d"}});
const io=new Server(app.server,{cors:{origin:true}}); setIO(io); startChessClockTicker(io);
declare module "fastify" { interface FastifyRequest { player: PlayerSummary } }
app.decorateRequest("player", null as unknown as PlayerSummary);
type AuthRequest=FastifyRequest;
app.decorate("authenticate",async(req:AuthRequest,reply:any)=>{try{await req.jwtVerify(); const claims=req.user as any; const r=await pool.query("SELECT id, username, display_name AS \"displayName\", avatar_url AS \"avatarUrl\", flair FROM users WHERE id=$1",[claims.id]); if(!r.rowCount)throw new Error(); req.player=r.rows[0] as PlayerSummary;}catch{reply.code(401).send({error:{code:"UNAUTHORIZED",message:"Please sign in again."}});}});
const auth={preHandler:(app as any).authenticate};
function failure(error:unknown,reply:any){const m=error instanceof Error?error.message:"INTERNAL_ERROR"; const map:Record<string,[number,string]>={ROOM_NOT_FOUND:[404,"Room not found or expired."],ROOM_STARTED:[409,"That room has already started."],ROOM_PRIVATE:[403,"Use the exact room code to join this private room."],ROOM_FULL:[409,"That room is full."],HOST_ONLY:[403,"Only the host can start the match."],NOT_IN_ROOM:[403,"You are not in this room."],HOST_ALWAYS_READY:[400,"The host is ready automatically."],PLAYERS_NOT_READY:[409,"Wait for every player to ready up."],GAME_UNAVAILABLE:[404,"That game is not available yet."],INVALID_INPUT:[400,"Check the supplied values."],CODE_GENERATION_FAILED:[500,"Could not create a room code."]}; const [status,message]=map[m]??[500,"Something went wrong."]; return reply.code(status).send({error:{code:m,message}}); }
const devLogin=z.object({username:z.string().trim().min(2).max(24).regex(/^[a-zA-Z0-9_]+$/),displayName:z.string().trim().min(1).max(40)});
const createSchema=z.object({gameId:z.string(),map:z.string().min(1).max(40),mode:z.string().min(1).max(24),visibility:z.enum(["public","private"]),maxPlayers:z.number().int().min(2).max(8)});
app.get("/api/health",async(_req,reply)=>{let r=false,d=false; try{await redis.ping();r=true;}catch{} try{await pool.query("SELECT 1");d=true;}catch{} return reply.code(r&&d?200:503).send({ok:r&&d,redis:r,db:d});});
app.get("/api/games",async()=>gameList);
app.post("/api/auth/dev-login",async(req,reply)=>{const parsed=devLogin.safeParse(req.body); if(!parsed.success)return failure(new Error("INVALID_INPUT"),reply); const {username,displayName}=parsed.data; try{const q=await pool.query(`INSERT INTO users(username,display_name,avatar_url) VALUES($1,$2,$3) ON CONFLICT(username) DO UPDATE SET display_name=EXCLUDED.display_name RETURNING id,username,display_name AS "displayName",avatar_url AS "avatarUrl",flair`,[username,displayName,`https://api.dicebear.com/7.x/pixel-art/svg?seed=${encodeURIComponent(username)}`]);const user=q.rows[0] as PlayerSummary;return {token:app.jwt.sign({id:user.id}),user};}catch(e){req.log.error(e);return failure(e,reply);}});
app.get("/api/me",auth,async(req:AuthRequest)=>req.player);
app.get("/api/rooms",auth,async(req:any)=>({rooms:await listRooms(String(req.query.gameId??""))}));
app.get("/api/rooms/code/:code",auth,async(req:any,reply)=>{const room=await getRoom(String(req.params.code).toUpperCase());return room??reply.code(404).send({error:{code:"ROOM_NOT_FOUND",message:"Room not found or expired."}});});
app.post("/api/rooms",{...auth},async(req:AuthRequest,reply)=>{const p=createSchema.safeParse(req.body);if(!p.success)return failure(new Error("INVALID_INPUT"),reply);try{const game=gameList.find(g=>g.id===p.data.gameId);if(!game||game.status!=="active"||p.data.maxPlayers>game.maxPlayers||(game.maps.length>0&&!game.maps.includes(p.data.map))||!game.modes.includes(p.data.mode))return failure(new Error("INVALID_INPUT"),reply);const room=await createRoom(req.player,p.data);io.emit("room:created",{room:summary(room)});return room;}catch(e){return failure(e,reply);}});
app.post("/api/rooms/:code/join",auth,async(req:AuthRequest,reply)=>{try{const room=await joinRoom((req.params as any).code,req.player);io.to(`room:${room.code}`).emit("room:state",room);return room;}catch(e){return failure(e,reply);}});
app.post("/api/rooms/:code/leave",auth,async(req:AuthRequest,reply)=>{try{return await leaveRoom((req.params as any).code,req.player.id);}catch(e){return failure(e,reply);}});
app.post("/api/rooms/:code/ready",auth,async(req:AuthRequest,reply)=>{try{return await setReady((req.params as any).code,req.player.id);}catch(e){return failure(e,reply);}});
app.post("/api/rooms/:code/start",auth,async(req:AuthRequest,reply)=>{try{const handoff=await startRoom((req.params as any).code,req.player.id);await initMatchFromHandoff(handoff);return handoff;}catch(e){return failure(e,reply);}});
app.post("/api/matchmaking/quick",auth,async(req:AuthRequest,reply)=>{const p=z.object({gameId:z.string()}).safeParse(req.body);if(!p.success)return failure(new Error("INVALID_INPUT"),reply);try{const out=await quickMatch(req.player,p.data.gameId);if(out.joined.players.length===1)io.emit("room:created",{room:out.room});return out;}catch(e){return failure(e,reply);}});
app.post("/api/session/result",auth,async(_req,reply)=>reply.code(501).send({error:{code:"NOT_IMPLEMENTED",message:"Session result persistence is out of scope for the lobby MVP."}}));
app.setErrorHandler((error,_req,reply)=>{app.log.error(error);reply.code(500).send({error:{code:"INTERNAL_ERROR",message:"Something went wrong."}});});

await redis.del("presence:users");
const userSockets=new Map<string,Set<string>>(); let presenceTimer:NodeJS.Timeout|undefined;
async function broadcastPresence(){clearTimeout(presenceTimer);presenceTimer=setTimeout(async()=>{io.emit("presence:update",await presenceSnapshot());},1000);}
io.use(async(socket,next)=>{try{const token=socket.handshake.auth?.token;if(!token)throw new Error();const claims=app.jwt.verify<{id:string}>(token);const result=await pool.query("SELECT id,username,display_name AS \"displayName\",avatar_url AS \"avatarUrl\",flair FROM users WHERE id=$1",[claims.id]);if(!result.rowCount)throw new Error();socket.data.user=result.rows[0] as PlayerSummary;next();}catch{next(new Error("unauthorized"));}});
io.on("connection",async socket=>{const user=socket.data.user as PlayerSummary;socket.join(`user:${user.id}`);const sockets=userSockets.get(user.id)??new Set<string>();sockets.add(socket.id);userSockets.set(user.id,sockets);if(sockets.size===1)await redis.multi().sadd("presence:users",user.id).expire("presence:users",86400).exec();await broadcastPresence();
 socket.on("room:subscribe",async({code}:{code:string})=>{const room=await getRoom(String(code).toUpperCase());if(!room?.players.some(p=>p.id===user.id))return;socket.join(`room:${room.code}`);socket.emit("room:state",room);});socket.on("room:unsubscribe",({code}:{code:string})=>socket.leave(`room:${String(code).toUpperCase()}`));socket.on("rtc:signal",async({code,targetUserId,signal}:{code:string;targetUserId:string;signal:unknown})=>{const room=await getRoom(String(code).toUpperCase());if(room?.players.some(p=>p.id===user.id)&&room.players.some(p=>p.id===targetUserId))io.to(`user:${targetUserId}`).emit("rtc:signal",{fromUserId:user.id,signal});});
 registerChessHandlers(io,socket,user);
 socket.on("disconnect",async()=>{const current=userSockets.get(user.id);current?.delete(socket.id);if(!current?.size){userSockets.delete(user.id);await redis.srem("presence:users",user.id);await leaveCurrent(user.id);await handleChessDisconnect(io,user.id);}await broadcastPresence();});
});
await app.listen({port,host:"0.0.0.0"});
