import Fastify, { type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import cookie from "@fastify/cookie";
import { authRoutes, session } from "./auth.js";
import { jwtSecret } from "./config.js";
import { profileRoutes } from "./profile.js";
import { communityRoutes } from "./community.js";
import { postRoutes } from "./posts.js";
import { mediaRoutes } from "./media.js";
import { socialGraphRoutes } from "./socialGraph.js";
import { createMessage, emitMemberPresence, emitTyping, membership, messagingRoutes, setMessagingIO } from "./messaging.js";
import { confessionRoutes } from "./confessions.js";
import { collegeCornerRoutes } from "./collegeCorner.js";
import { discoveryRoutes } from "./discovery.js";
import { techHubRoutes } from "./techHub.js";
import { notificationRoutes, setNotificationIO } from "./notifications.js";
import { drainMediaCleanup } from "./services/mediaCleanup.js";
import { Server } from "socket.io";
import { z } from "zod";
import { pool, redis } from "./db/clients.js";
import { createRoom, getRoom, joinRoom, leaveRoom, leaveCurrent, listRooms, presenceSnapshot, quickMatch, setIO, setReady, startRoom, summary, gameList, type PlayerSummary } from "./services/roomService.js";

// The only public ingress is one Nginx hop; use the client IP it appends for auth limits.
const app=Fastify({logger:true,trustProxy:(_address,hop)=>hop===0});
const port=Number(process.env.PORT??3000); const secret=jwtSecret;
await app.register(cors,{origin:true,credentials:true}); await app.register(cookie); await app.register(jwt,{secret,sign:{expiresIn:"15m"}}); authRoutes(app); profileRoutes(app); communityRoutes(app); postRoutes(app); mediaRoutes(app); socialGraphRoutes(app); messagingRoutes(app); confessionRoutes(app); collegeCornerRoutes(app); discoveryRoutes(app); techHubRoutes(app); notificationRoutes(app);
const io=new Server(app.server,{cors:{origin:true}}); setIO(io);setMessagingIO(io);setNotificationIO(io);
declare module "fastify" { interface FastifyRequest { player: PlayerSummary } }
app.decorateRequest("player", null as unknown as PlayerSummary);
type AuthRequest=FastifyRequest;
app.decorate("authenticate",async(req:AuthRequest,reply:any)=>{const account=await session(app,req);if(!account)return reply.code(401).send({error:{code:"UNAUTHORIZED",message:"Please sign in again."}});req.player={id:account.id,username:account.username,displayName:account.visibleName??"",avatarUrl:account.avatarUrl,flair:account.flair};if(!account.name||!account.visibleName)return reply.code(403).send({error:{code:"PROFILE_INCOMPLETE",message:"Complete your profile before entering the arcade."}});});
const auth={preHandler:(app as any).authenticate};
function failure(error:unknown,reply:any){const m=error instanceof Error?error.message:"INTERNAL_ERROR"; const map:Record<string,[number,string]>={ROOM_NOT_FOUND:[404,"Room not found or expired."],ROOM_STARTED:[409,"That room has already started."],ROOM_PRIVATE:[403,"Use the exact room code to join this private room."],ROOM_FULL:[409,"That room is full."],HOST_ONLY:[403,"Only the host can start the match."],NOT_IN_ROOM:[403,"You are not in this room."],HOST_ALWAYS_READY:[400,"The host is ready automatically."],PLAYERS_NOT_READY:[409,"Wait for every player to ready up."],GAME_UNAVAILABLE:[404,"That game is not available yet."],INVALID_INPUT:[400,"Check the supplied values."],CODE_GENERATION_FAILED:[500,"Could not create a room code."]}; const [status,message]=map[m]??[500,"Something went wrong."]; return reply.code(status).send({error:{code:m,message}}); }
const createSchema=z.object({gameId:z.string(),map:z.string().min(1).max(40),mode:z.string().min(1).max(24),visibility:z.enum(["public","private"]),maxPlayers:z.number().int().min(2).max(8)});
app.get("/api/health",async(_req,reply)=>{let r=false,d=false; try{await redis.ping();r=true;}catch{} try{await pool.query("SELECT 1");d=true;}catch{} return reply.code(r&&d?200:503).send({ok:r&&d,redis:r,db:d});});
app.get("/api/games",async()=>gameList);
app.get("/api/me",async(req,reply)=>{const account=await session(app,req);return account??reply.code(401).send({error:{code:"UNAUTHORIZED",message:"Please sign in again."}});});
app.get("/api/rooms",auth,async(req:any)=>({rooms:await listRooms(String(req.query.gameId??""))}));
app.get("/api/rooms/code/:code",auth,async(req:any,reply)=>{const room=await getRoom(String(req.params.code).toUpperCase());return room??reply.code(404).send({error:{code:"ROOM_NOT_FOUND",message:"Room not found or expired."}});});
app.post("/api/rooms",{...auth},async(req:AuthRequest,reply)=>{const p=createSchema.safeParse(req.body);if(!p.success)return failure(new Error("INVALID_INPUT"),reply);try{const game=gameList.find(g=>g.id===p.data.gameId);if(!game||game.status!=="active"||p.data.maxPlayers>game.maxPlayers||!game.maps.includes(p.data.map)||!game.modes.includes(p.data.mode))return failure(new Error("INVALID_INPUT"),reply);const room=await createRoom(req.player,p.data);io.emit("room:created",{room:summary(room)});return room;}catch(e){return failure(e,reply);}});
app.post("/api/rooms/:code/join",auth,async(req:AuthRequest,reply)=>{try{const room=await joinRoom((req.params as any).code,req.player);io.to(`room:${room.code}`).emit("room:state",room);return room;}catch(e){return failure(e,reply);}});
app.post("/api/rooms/:code/leave",auth,async(req:AuthRequest,reply)=>{try{return await leaveRoom((req.params as any).code,req.player.id);}catch(e){return failure(e,reply);}});
app.post("/api/rooms/:code/ready",auth,async(req:AuthRequest,reply)=>{try{return await setReady((req.params as any).code,req.player.id);}catch(e){return failure(e,reply);}});
app.post("/api/rooms/:code/start",auth,async(req:AuthRequest,reply)=>{try{return await startRoom((req.params as any).code,req.player.id);}catch(e){return failure(e,reply);}});
app.post("/api/matchmaking/quick",auth,async(req:AuthRequest,reply)=>{const p=z.object({gameId:z.string()}).safeParse(req.body);if(!p.success)return failure(new Error("INVALID_INPUT"),reply);try{const out=await quickMatch(req.player,p.data.gameId);if(out.joined.players.length===1)io.emit("room:created",{room:out.room});return out;}catch(e){return failure(e,reply);}});
app.post("/api/session/result",auth,async(_req,reply)=>reply.code(501).send({error:{code:"NOT_IMPLEMENTED",message:"Session result persistence is out of scope for the lobby MVP."}}));
app.setErrorHandler((error,_req,reply)=>{app.log.error(error);const issue=error as {statusCode?:number;message?:string};const status=issue.statusCode&&issue.statusCode>=400&&issue.statusCode<500?issue.statusCode:500;reply.code(status).send({error:{code:status===500?"INTERNAL_ERROR":"INVALID_REQUEST",message:status===500?"Something went wrong.":issue.message}});});

await redis.del("presence:users");
const userSockets=new Map<string,Set<string>>(); let presenceTimer:NodeJS.Timeout|undefined;
async function broadcastPresence(){clearTimeout(presenceTimer);presenceTimer=setTimeout(async()=>{io.emit("presence:update",await presenceSnapshot());},1000);}
io.use(async(socket,next)=>{try{const token=socket.handshake.auth?.token;if(!token)throw new Error();const claims=app.jwt.verify<{id?:string;sub?:string;jti:string}>(token);const result=await pool.query('SELECT id,(\'student_\'||left(replace(id::text,\'-\',\'\'),8)) AS username,name,visible_name AS "displayName",avatar_url AS "avatarUrl",flair FROM users WHERE id=$1 AND (email_verified_at IS NOT NULL OR access_approved_at IS NOT NULL) AND EXISTS (SELECT 1 FROM user_sessions WHERE id=$2 AND user_id=users.id AND revoked_at IS NULL AND expires_at>now())',[claims.id??claims.sub,claims.jti]);const account=result.rows[0];if(!account?.name||!account?.displayName)throw new Error();delete account.name;socket.data.user=account as PlayerSummary;next();}catch{next(new Error("unauthorized"));}});
io.on("connection",async socket=>{const user=socket.data.user as PlayerSummary;socket.join(`user:${user.id}`);const sockets=userSockets.get(user.id)??new Set<string>();sockets.add(socket.id);userSockets.set(user.id,sockets);if(sockets.size===1){await redis.multi().sadd("presence:users",user.id).expire("presence:users",86400).exec();await emitMemberPresence(user.id,true);}await broadcastPresence();
 socket.on("conversation:subscribe",async({conversationId}:{conversationId:string},ack?: (value:unknown)=>void)=>{if(!await membership(String(conversationId),user.id)){ack?.({ok:false,error:"CONVERSATION_FORBIDDEN"});return;}socket.join(`conversation:${conversationId}`);ack?.({ok:true});});
 socket.on("conversation:unsubscribe",({conversationId}:{conversationId:string})=>socket.leave(`conversation:${String(conversationId)}`));
 socket.on("message:send",async({conversationId,message}:{conversationId:string;message:unknown},ack?: (value:unknown)=>void)=>{try{const created=await createMessage(String(conversationId),user.id,message);ack?.({ok:true,message:created});}catch(cause){ack?.({ok:false,error:(cause as Error).message});}});
 socket.on("message:typing",async({conversationId,active}:{conversationId:string;active:boolean},ack?: (value:unknown)=>void)=>{const ok=await emitTyping(String(conversationId),user.id,active===true);ack?.({ok});});
 socket.on("room:subscribe",async({code}:{code:string})=>{const room=await getRoom(String(code).toUpperCase());if(!room?.players.some(p=>p.id===user.id))return;socket.join(`room:${room.code}`);socket.emit("room:state",room);});socket.on("room:unsubscribe",({code}:{code:string})=>socket.leave(`room:${String(code).toUpperCase()}`));socket.on("rtc:signal",async({code,targetUserId,signal}:{code:string;targetUserId:string;signal:unknown})=>{const room=await getRoom(String(code).toUpperCase());if(room?.players.some(p=>p.id===user.id)&&room.players.some(p=>p.id===targetUserId))io.to(`user:${targetUserId}`).emit("rtc:signal",{fromUserId:user.id,signal});});
 socket.on("disconnect",async()=>{const current=userSockets.get(user.id);current?.delete(socket.id);if(!current?.size){userSockets.delete(user.id);await redis.srem("presence:users",user.id);await emitMemberPresence(user.id,false);await leaveCurrent(user.id);}await broadcastPresence();});
});
const cleanupTimer=setInterval(()=>{void drainMediaCleanup().catch(()=>app.log.error('Media cleanup scheduling failed'));},60*60*1000);
cleanupTimer.unref();app.addHook('onClose',async()=>clearInterval(cleanupTimer));
await app.listen({port,host:"0.0.0.0"});
void drainMediaCleanup().catch(()=>app.log.error('Media cleanup scheduling failed'));
