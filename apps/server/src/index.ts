import Fastify, { type FastifyRequest } from "fastify";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import cookie from "@fastify/cookie";
import { authRoutes, session } from "./auth.js";
import { adminAuthRoutes } from './adminAuth.js';
import { adminRoutes,setAdminIO } from './adminRoutes.js';
import {adminOperations} from './adminOperations.js';
import {setting} from './platformPolicy.js';
import {campusHighlightRoutes} from './campusHighlights.js';
import { gameInternalSecret, jwtSecret, publicOrigin } from "./config.js";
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
import { recordAbandonedMatch, recordMatchResult, ResultError, interruptFailedMatches } from "./gameResults.js";
import { gamingRankingRoutes } from './gamingRankings.js';
import { canWatchTournament, tournamentRoutes } from './tournaments.js';
import { academicRoutes } from './academic.js';
import { reputationRoutes } from './reputation.js';
import { BracketError, reviewTournamentDeadlines, setBracketIO } from './tournamentBrackets.js';
import { Server } from "socket.io";
import { z } from "zod";
import { pool, redis } from "./db/clients.js";
import { allowsRoomMap,availableGames,createRoom, expireEmptyWaitingRooms, getRoom, joinRoom, leaveRoom, leaveCurrent, listRooms, presenceSnapshot, quickMatch, reconcileWaitingPlayer, recoverWaitingRoomDeadlines, setIO, setReady, startRoom, summary, gameList, type PlayerSummary } from "./services/roomService.js";

// Nginx is the sole ingress and overwrites the forwarded client IP.
const app = Fastify({
  logger: true,
  disableRequestLogging: true,
  requestIdHeader: false,
  genReqId: () => randomUUID(),
  trustProxy: (_address, hop) => hop === 0,
});
const port=Number(process.env.PORT??3000); const secret=jwtSecret;
await app.register(cors, { origin: publicOrigin ?? true, credentials: true });
await app.register(cookie);
await app.register(jwt,{secret,sign:{expiresIn:"15m"}});
const eventLoop = monitorEventLoopDelay({ resolution: 20 });
eventLoop.enable();
const requestMetrics = new Map<string, { count: number; durationMs: number; over250ms: number; over1000ms: number }>();
app.addHook("onRequest", async (request, reply) => {
  reply.header("x-request-id", request.id);
  if (publicOrigin && !["GET", "HEAD", "OPTIONS"].includes(request.method) &&
      (request.headers["sec-fetch-site"] === "cross-site" ||
        (request.headers.origin && request.headers.origin !== publicOrigin))) {
    return reply.code(403).send({ error: { code: "FORBIDDEN_ORIGIN", message: "Request origin is not allowed." } });
  }
});
app.addHook("onResponse", async (request, reply) => {
  const route = request.routeOptions.url ?? "unmatched";
  const method = request.routeOptions.method ?? "unknown";
  const status = reply.statusCode;
  const durationMs = reply.elapsedTime;
  const key = `${method} ${route} ${Math.floor(status / 100)}xx`;
  const metric = requestMetrics.get(key) ?? { count: 0, durationMs: 0, over250ms: 0, over1000ms: 0 };
  metric.count++;
  metric.durationMs += durationMs;
  if (durationMs > 250) metric.over250ms++;
  if (durationMs > 1_000) metric.over1000ms++;
  requestMetrics.set(key, metric);
  request.log.info({ method, route, status, durationMs }, "request completed");
});
app.addHook('preHandler',async(request,reply)=>{
  const path=request.url.split('?')[0]??'';
  if(path.startsWith('/api/admin/')||path==='/api/health'||path==='/api/health/live'||path.startsWith('/api/internal/'))return;
  if(await setting('maintenance_mode'))return reply.code(503).send({error:{code:'MAINTENANCE_MODE'}});
  if(request.method!=='POST'&&request.method!=='PUT'&&request.method!=='PATCH')return;
  if(path==='/api/auth/register'&&!(await setting('registration_open')))return reply.code(503).send({error:{code:'REGISTRATION_CLOSED'}});
  if(path.startsWith('/api/conversations')&&!(await setting('messaging_enabled')))return reply.code(403).send({error:{code:'MESSAGING_DISABLED'}});
  if(path.startsWith('/api/media')&&!(await setting('uploads_enabled')))return reply.code(403).send({error:{code:'UPLOADS_DISABLED'}});
  const contentCreate=path==='/api/posts'||path==='/api/confessions'||path==='/api/college-corner';
  if(contentCreate&&!(await setting('posts_enabled')))return reply.code(403).send({error:{code:'POSTS_DISABLED'}});
  if(path==='/api/confessions'||contentCreate&&(request.body as {anonymous?:boolean}|null)?.anonymous===true){if(!(await setting('anonymous_posts_enabled')))return reply.code(403).send({error:{code:'ANONYMOUS_POSTS_DISABLED'}});}
  if(contentCreate&&typeof (request.body as {body?:unknown}|null)?.body==='string'&&String((request.body as {body:string}).body).length>Number(await setting('max_post_length')))return reply.code(400).send({error:{code:'POST_TOO_LONG'}});
  if(path==='/api/communities'&&!(await setting('community_creation_enabled')))return reply.code(403).send({error:{code:'COMMUNITY_CREATION_DISABLED'}});
});
authRoutes(app); adminAuthRoutes(app); await app.register(adminRoutes,{prefix:'/api/admin'});await app.register(adminOperations,{prefix:'/api/admin'}); profileRoutes(app); communityRoutes(app); postRoutes(app); mediaRoutes(app); socialGraphRoutes(app); messagingRoutes(app); confessionRoutes(app); collegeCornerRoutes(app); discoveryRoutes(app); techHubRoutes(app); notificationRoutes(app);
const io = new Server(app.server, {
  cors: { origin: publicOrigin ?? true },
  maxHttpBufferSize: 32 * 1024,
  allowRequest: (request, callback) => {
    const origin = request.headers.origin;
    callback(null, !publicOrigin || !origin || origin === publicOrigin);
  },
});
setIO(io);setMessagingIO(io);setNotificationIO(io);setAdminIO(io);setBracketIO(io);
declare module "fastify" { interface FastifyRequest { player: PlayerSummary } }
app.decorateRequest("player", null as unknown as PlayerSummary);
type AuthRequest=FastifyRequest;
app.decorate("authenticate",async(req:AuthRequest,reply:any)=>{const account=await session(app,req);if(!account)return reply.code(401).send({error:{code:"UNAUTHORIZED",message:"Please sign in again."}});req.player={id:account.id,username:account.username,displayName:account.visibleName??"",avatarUrl:account.avatarUrl,flair:account.flair};if(!account.name||!account.visibleName)return reply.code(403).send({error:{code:"PROFILE_INCOMPLETE",message:"Complete your profile before entering the arcade."}});});
const auth={preHandler:(app as any).authenticate};
function failure(error:unknown,reply:any){const m=error instanceof Error?error.message:"INTERNAL_ERROR"; const map:Record<string,[number,string]>={ROOM_NOT_FOUND:[404,"Room not found or expired."],ROOM_STARTED:[409,"That room has already started."],ROOM_PRIVATE:[403,"Use the exact room code to join this private room."],ROOM_FULL:[409,"That room is full."],HOST_ONLY:[403,"Only the host can start the match."],NOT_IN_ROOM:[403,"You are not in this room."],HOST_ALWAYS_READY:[400,"The host is ready automatically."],PLAYERS_NOT_READY:[409,"Wait for every player to ready up."],GAME_UNAVAILABLE:[404,"That game is not available yet."],GAME_SERVER_UNAVAILABLE:[503,"No game server has room for this match."],USER_IN_OTHER_ROOM:[409,"Leave your current room before joining another."],INVALID_INPUT:[400,"Check the supplied values."],CODE_GENERATION_FAILED:[500,"Could not create a room code."]}; const code=Object.hasOwn(map,m)?m:"INTERNAL_ERROR"; const [status,message]=map[code]??[500,"Something went wrong."]; return reply.code(status).send({error:{code,message}}); }
const createSchema=z.object({gameId:z.string(),map:z.string().min(1).max(40),mode:z.string().min(1).max(24),visibility:z.enum(["public","private"]),maxPlayers:z.number().int().min(1).max(40)});
app.get("/api/health/live", async () => ({ ok: true }));
app.get("/api/health", async (_request, reply) => {
  const [redisUp, dbUp] = await Promise.all([
    redis.ping().then(() => true, () => false),
    pool.query("SELECT 1").then(() => true, () => false),
  ]);
  const ok = redisUp && dbUp;
  return reply.code(ok ? 200 : 503).send({ ok, redis: redisUp, db: dbUp });
});
app.get("/api/games",async()=>availableGames());
gamingRankingRoutes(app);
academicRoutes(app);
reputationRoutes(app);
campusHighlightRoutes(app);
app.get("/api/me",async(req,reply)=>{const account=await session(app,req);return account??reply.code(401).send({error:{code:"UNAUTHORIZED",message:"Please sign in again."}});});
app.get('/api/chess/current',auth,async(req:AuthRequest)=>{
  const code=await redis.get(`userRoom:${req.player.id}`);
  const room=code?await getRoom(code):null;
  if(room?.gameId!=='chess'||!room.sessionId)return {handoff:null};
  const raw=await redis.get(`game:handoff:${room.sessionId}`);
  const handoff=raw?JSON.parse(raw):null;
  return {handoff:handoff?.players.some((player:PlayerSummary)=>player.id===req.player.id)?handoff:null};
});
app.get('/api/presence',auth,async()=>presenceSnapshot());
function validGameSecret(value:unknown){if(typeof value!=="string"||gameInternalSecret.length<32)return false;const supplied=Buffer.from(value),secret=Buffer.from(gameInternalSecret);return supplied.length===secret.length&&timingSafeEqual(supplied,secret);}
app.get("/api/internal/metrics", async (request, reply) => {
  if (!validGameSecret(request.headers["x-game-internal-secret"])) {
    return reply.code(403).send({ error: { code: "FORBIDDEN" } });
  }
  reply.header("cache-control", "no-store");
  return {
    uptimeSeconds: process.uptime(),
    rssBytes: process.memoryUsage().rss,
    eventLoopLagP99Ms: eventLoop.percentile(99) / 1e6,
    eventLoopUtilization: performance.eventLoopUtilization().utilization,
    sockets: io.engine.clientsCount,
    pool: { total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount },
    mediaJobs: (await pool.query(`SELECT count(*)::int AS pending,
      count(*) FILTER (WHERE attempts>0)::int AS attempted,
      coalesce(extract(epoch FROM now()-min(created_at)),0)::float8 AS "oldestSeconds"
      FROM media_cleanup_jobs`)).rows[0],
    requests: Object.fromEntries(requestMetrics),
  };
});
app.post("/api/internal/game/admit",async(req,reply)=>{
  if(!validGameSecret(req.headers["x-game-internal-secret"]))return reply.code(403).send({error:{code:"FORBIDDEN"}});
  const body=z.object({sessionId:z.string().uuid()}).safeParse(req.body);if(!body.success)return reply.code(400).send({error:{code:"INVALID_INPUT"}});
  const account=await session(app,req);if(!account)return reply.code(401).send({error:{code:"UNAUTHORIZED"}});
  const raw=await redis.get(`game:handoff:${body.data.sessionId}`);if(!raw)return reply.code(404).send({error:{code:"MATCH_NOT_FOUND"}});
  const handoff=JSON.parse(raw) as {players:Array<{id:string}>};if(!handoff.players.some(p=>p.id===account.id))return reply.code(403).send({error:{code:"FORBIDDEN"}});
  return {userId:account.id,handoff};
});
const resultBase=z.object({sessionId:z.string().uuid(),gameId:z.enum(["slither","paperio","chess","tankwars"]),roomCode:z.string().length(6),startedAt:z.iso.datetime(),endedAt:z.iso.datetime()});
const resultSchema=z.discriminatedUnion('status',[
  resultBase.extend({status:z.literal('completed'),players:z.array(z.object({userId:z.string().uuid(),score:z.number().finite().min(0).max(1000000),rank:z.number().int().min(1).max(40),winner:z.boolean()}).strict()).min(1).max(40)}).strict(),
  resultBase.extend({status:z.literal('abandoned'),players:z.array(z.never()).length(0)}).strict()
]);
app.post("/api/internal/game/result",async(req,reply)=>{if(!validGameSecret(req.headers["x-game-internal-secret"]))return reply.code(403).send({error:{code:"FORBIDDEN"}});
  const serverId=req.headers["x-game-server-id"];if(typeof serverId!=="string"||serverId.length>100)return reply.code(400).send({error:{code:"INVALID_SERVER"}});
  const parsed=resultSchema.safeParse(req.body);if(!parsed.success)return reply.code(400).send({error:{code:"INVALID_RESULT"}});
  try{
    const result=parsed.data.status==='abandoned'?await recordAbandonedMatch(parsed.data,serverId):await recordMatchResult(parsed.data,serverId);
    return {ok:true,...result};
  }catch(error){if(error instanceof ResultError){const status=error.code==="MATCH_NOT_FOUND"?404:error.code==="RESULT_CONFLICT"||error.code==="MATCH_INTERRUPTED"?409:422;return reply.code(status).send({error:{code:error.code}});}throw error;}
});
app.get("/api/matches",auth,async(req:AuthRequest,reply)=>{const parsed=z.object({cursor:z.string().optional(),limit:z.coerce.number().int().min(1).max(50).default(20)}).safeParse(req.query);if(!parsed.success)return reply.code(400).send({error:{code:"INVALID_QUERY"}});
  let time:string|null=null,id:string|null=null;if(parsed.data.cursor){try{const [partTime,partId]=Buffer.from(parsed.data.cursor,"base64url").toString().split("|");if(!partTime||!partId||!Number.isFinite(Date.parse(partTime))||!z.string().uuid().safeParse(partId).success)throw new Error();time=partTime;id=partId;}catch{return reply.code(400).send({error:{code:"INVALID_CURSOR"}});}}
  const found=await pool.query(`SELECT m.id,m.game_id AS "gameId",m.map,m.mode,m.clock_seconds AS "clockSeconds",m.status,m.started_at AS "startedAt",m.ended_at AS "endedAt",p.score::float8 AS score,p.rank,p.winner FROM game_match_participants p JOIN game_matches m ON m.id=p.match_id WHERE p.user_id=$1 AND ($2::timestamptz IS NULL OR (m.started_at,m.id)<($2::timestamptz,$3::uuid)) ORDER BY m.started_at DESC,m.id DESC LIMIT $4`,[req.player.id,time,id,parsed.data.limit+1]);
  const rows=found.rows.slice(0,parsed.data.limit);const last=rows.at(-1);return {matches:rows,nextCursor:found.rows.length>parsed.data.limit&&last?Buffer.from(`${(last.startedAt as Date).toISOString()}|${last.id}`).toString("base64url"):null};
});
app.post('/api/matches/:id/report',auth,async(req:AuthRequest,reply)=>{const matchId=z.string().uuid().safeParse((req.params as {id:string}).id),body=z.object({reportedId:z.string().uuid(),reason:z.string().trim().min(3).max(500)}).strict().safeParse(req.body);
  if(!matchId.success||!body.success||body.data.reportedId===req.player.id)return reply.code(400).send({error:{code:'INVALID_REPORT'}});
  const participants=await pool.query('SELECT user_id FROM game_match_participants WHERE match_id=$1 AND user_id IN ($2,$3)',[matchId.data,req.player.id,body.data.reportedId]);if(participants.rowCount!==2)return reply.code(403).send({error:{code:'MATCH_PARTICIPANT_REQUIRED'}});
  await pool.query('INSERT INTO game_reports(match_id,reporter_id,reported_id,reason) VALUES($1,$2,$3,$4) ON CONFLICT(match_id,reporter_id,reported_id) DO UPDATE SET reason=excluded.reason,created_at=now()',[matchId.data,req.player.id,body.data.reportedId,body.data.reason]);return reply.code(202).send({ok:true});
});
app.post('/api/chess/:id/rematch',auth,async(req:AuthRequest,reply)=>{
  const match=z.string().uuid().safeParse((req.params as {id:string}).id);
  if(!match.success)return reply.code(400).send({error:{code:'INVALID_MATCH'}});
  const result=await pool.query(`SELECT m.mode,u.id,u.username,u.visible_name AS "displayName",u.avatar_url AS "avatarUrl",guild_primary_flair(u.id,u.flair) AS flair
    FROM game_matches m JOIN game_match_participants p ON p.match_id=m.id JOIN users u ON u.id=p.user_id
    WHERE m.id=$1 AND m.game_id='chess' AND m.status='completed' AND u.banned_at IS NULL
      AND (u.suspended_until IS NULL OR u.suspended_until<=now())
      AND (u.email_verified_at IS NOT NULL OR u.access_approved_at IS NOT NULL)
      AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=u.id) OR (b.blocked_id=$2 AND b.blocker_id=u.id))`,[match.data,req.player.id]);
  if(result.rowCount!==2||!result.rows.some(player=>player.id===req.player.id))return reply.code(403).send({error:{code:'REMATCH_UNAVAILABLE'}});
  const key=`chess:rematch:${match.data}`,cached=await redis.get(`${key}:handoff`);
  if(cached)return {handoff:JSON.parse(cached)};
  const count=await redis.eval("redis.call('SADD',KEYS[1],ARGV[1]); redis.call('EXPIRE',KEYS[1],90); return redis.call('SCARD',KEYS[1])",1,key,req.player.id);
  if(count!==2||!await redis.set(`${key}:starting`,'1','EX',90,'NX'))return {handoff:null};
  // The game server clears the previous assignments before delivering its completed result.
  if((await redis.mget(...result.rows.map(player=>`userRoom:${player.id}`))).some(Boolean)){
    await redis.del(key,`${key}:starting`);
    return reply.code(409).send({error:{code:'PLAYER_ALREADY_IN_A_ROOM'}});
  }
  const guest=result.rows.find(player=>player.id!==req.player.id)!;
  let code:string|undefined;
  try{
    const room=await createRoom(req.player,{gameId:'chess',map:'Classic',mode:guest.mode==='rapid'?'rapid':'blitz',visibility:'private',maxPlayers:2},true);
    code=room.code;
    await joinRoom(code,guest,true);
    await setReady(code,guest.id);
    const handoff=await startRoom(code,req.player.id);
    await redis.set(`${key}:handoff`,JSON.stringify(handoff),'EX',90);
    return {handoff};
  }catch(error){
    if(code){await leaveRoom(code,guest.id);await leaveRoom(code,req.player.id);}
    await redis.del(key,`${key}:starting`);
    return failure(error,reply);
  }
});
tournamentRoutes(app);
app.get("/api/rooms",auth,async(req:any)=>({rooms:await listRooms(String(req.query.gameId??""))}));
app.get("/api/rooms/code/:code",auth,async(req:any,reply)=>{const room=await getRoom(String(req.params.code).toUpperCase());return room&&(!room.tournament||room.tournament.playerIds.includes(req.player.id))?room:reply.code(404).send({error:{code:"ROOM_NOT_FOUND",message:"Room not found or expired."}});});
app.post("/api/rooms",{...auth},async(req:AuthRequest,reply)=>{const p=createSchema.safeParse(req.body);if(!p.success)return failure(new Error("INVALID_INPUT"),reply);try{const game=(await availableGames()).find(g=>g.id===p.data.gameId);if(!game||game.status!=="active"||p.data.maxPlayers>game.maxPlayers||!allowsRoomMap(game,p.data.map)||!game.modes.includes(p.data.mode))return failure(new Error("INVALID_INPUT"),reply);const room=await createRoom(req.player,p.data);if(room.gameId!=="tankwars"||room.visibility==="public")io.emit("room:created",{room:summary(room)});return room;}catch(e){return failure(e,reply);}});
app.post("/api/rooms/:code/join",auth,async(req:AuthRequest,reply)=>{try{const room=await joinRoom((req.params as any).code,req.player);io.to(`room:${room.code}`).emit("room:state",room);return room;}catch(e){return failure(e,reply);}});
app.post("/api/rooms/:code/leave",auth,async(req:AuthRequest,reply)=>{try{return await leaveRoom((req.params as any).code,req.player.id);}catch(e){return failure(e,reply);}});
app.post("/api/rooms/:code/ready",auth,async(req:AuthRequest,reply)=>{try{return await setReady((req.params as any).code,req.player.id);}catch(e){return failure(e,reply);}});
app.post("/api/rooms/:code/start",auth,async(req:AuthRequest,reply)=>{try{return await startRoom((req.params as any).code,req.player.id);}catch(e){return e instanceof BracketError?reply.code(e.status).send({error:{code:e.code}}):failure(e,reply);}});
app.post("/api/matchmaking/quick",auth,async(req:AuthRequest,reply)=>{const p=z.object({gameId:z.string(),mode:z.enum(["blitz","rapid"]).optional()}).safeParse(req.body);if(!p.success)return failure(new Error("INVALID_INPUT"),reply);try{const out=await quickMatch(req.player,p.data.gameId,p.data.mode);if(out.joined.players.length===1)io.emit("room:created",{room:out.room});return out;}catch(e){return failure(e,reply);}});
app.post("/api/session/result",auth,async(_req,reply)=>reply.code(403).send({error:{code:"SERVER_ONLY",message:"Match results are recorded by the game server."}}));
app.setErrorHandler((error, request, reply) => {
  const issue = error as { statusCode?: number };
  const status = issue.statusCode && issue.statusCode >= 400 && issue.statusCode < 500 ? issue.statusCode : 500;
  if (status === 500) request.log.error({ route: request.routeOptions.url }, "request failed");
  return reply.code(status).send({
    error: {
      code: status === 500 ? "INTERNAL_ERROR" : "INVALID_REQUEST",
      message: status === 500 ? "Something went wrong." : "Check the supplied request.",
    },
  });
});

await redis.del('presence:users','presence:arcade');
await recoverWaitingRoomDeadlines();
const userSockets=new Map<string,Set<string>>(),arcadeSockets=new Map<string,Set<string>>(); let presenceTimer:NodeJS.Timeout|undefined;
const conversationEvent = z.object({ conversationId: z.string().uuid() });
const roomEvent = z.object({ code: z.string().trim().min(4).max(12) });
const messageErrors = new Set(['CONVERSATION_FORBIDDEN', 'MESSAGE_REQUEST_PENDING',
  'INVALID_MESSAGE', 'INVALID_GAME_INVITE', 'INVALID_ATTACHMENT', 'INVALID_REPLY']);
async function broadcastPresence(){clearTimeout(presenceTimer);presenceTimer=setTimeout(()=>{void presenceSnapshot().then(value=>io.emit('presence:update',value)).catch(()=>{});},500);}
const roomUpdates=redis.duplicate();
roomUpdates.on('message',(_channel,raw)=>{
  try{
    const {code,gameId,reason}=JSON.parse(raw);
    io.to(`room:${code}`).emit('room:closed',{code,reason});
    io.emit('room:removed',{code,gameId});
    void broadcastPresence();
  }catch{}
});
await roomUpdates.subscribe('guild:room-closed');
let sweepingRooms=false;
const roomExpiryTimer=setInterval(()=>{
  if(sweepingRooms)return;
  sweepingRooms=true;
  void expireEmptyWaitingRooms().then(closed=>{if(closed)void broadcastPresence();})
    .catch(()=>app.log.warn('Waiting room cleanup will retry'))
    .finally(()=>{sweepingRooms=false;});
},250);
roomExpiryTimer.unref();
app.addHook('onClose',async()=>{clearInterval(roomExpiryTimer);roomUpdates.disconnect();});
async function leaveArcade(userId:string,socketId:string){
  const active=arcadeSockets.get(userId);
  if(!active?.delete(socketId)||active.size)return;
  arcadeSockets.delete(userId);
  await redis.srem('presence:arcade',userId);
  await leaveCurrent(userId,'disconnected');
  await broadcastPresence();
}
io.use(async(socket,next)=>{try{const token=socket.handshake.auth?.token;if(!token)throw new Error();const claims=app.jwt.verify<{id?:string;sub?:string;jti:string}>(token);const result=await pool.query('SELECT id,(\'student_\'||left(replace(id::text,\'-\',\'\'),8)) AS username,name,visible_name AS "displayName",avatar_url AS "avatarUrl",guild_primary_flair(id,flair) AS flair FROM users WHERE id=$1 AND banned_at IS NULL AND (suspended_until IS NULL OR suspended_until<=now()) AND (email_verified_at IS NOT NULL OR access_approved_at IS NOT NULL) AND EXISTS (SELECT 1 FROM user_sessions WHERE id=$2 AND user_id=users.id AND revoked_at IS NULL AND expires_at>now())',[claims.id??claims.sub,claims.jti]);const account=result.rows[0];if(!account?.name||!account?.displayName)throw new Error();delete account.name;socket.data.user=account as PlayerSummary;next();}catch{next(new Error("unauthorized"));}});
io.on("connection",socket=>{const user=socket.data.user as PlayerSummary;socket.join(`user:${user.id}`);const sockets=userSockets.get(user.id)??new Set<string>();sockets.add(socket.id);userSockets.set(user.id,sockets);
 if(sockets.size===1)void (async()=>{
   await redis.multi().sadd('presence:users',user.id).expire('presence:users',86400).exec();
   await emitMemberPresence(user.id,true);
   await broadcastPresence();
 })().catch(()=>app.log.warn('Connection presence update failed'));
 socket.on('arcade:enter',async()=>{
   const active=arcadeSockets.get(user.id)??new Set<string>();
   if(active.has(socket.id))return;
   active.add(socket.id);arcadeSockets.set(user.id,active);
   if(active.size===1){
     await redis.eval(`redis.call('SADD',KEYS[1],ARGV[1])
       local code=redis.call('GET','userRoom:'..ARGV[1])
       if code then redis.call('ZREM',KEYS[2],code) end
       return 1`,2,'presence:arcade','lobby:empty-deadlines',user.id);
     await reconcileWaitingPlayer(user.id);
   }
   await broadcastPresence();
 });
 socket.on('arcade:leave',async()=>leaveArcade(user.id,socket.id));
 socket.on('tournament:watch',async(id:unknown)=>{
   try{
     for(const room of socket.rooms)if(room.startsWith('tournament:'))socket.leave(room);
     if(await canWatchTournament(user.id,id))await socket.join(`tournament:${String(id)}`);
   }catch{app.log.warn('Tournament subscription failed');}
 });
 function event<Payload>(name: string, schema: z.ZodType<Payload>, handle: (payload: Payload) => unknown) {
   socket.on(name, (raw: unknown, ack: unknown) => {
     const reply = typeof ack === 'function' ? ack : () => {};
     const parsed = schema.safeParse(raw);
     if (!parsed.success) {
       reply({ ok: false, error: 'INVALID_REQUEST' });
       return;
     }
     void Promise.resolve().then(() => handle(parsed.data))
       .then(result => { if (result !== undefined) reply(result); })
       .catch((cause: unknown) => {
         const code = cause instanceof Error && messageErrors.has(cause.message) ? cause.message : 'INTERNAL_ERROR';
         if (code === 'INTERNAL_ERROR') app.log.warn({ event: name }, 'Socket event failed');
         reply({ ok: false, error: code });
       });
   });
 }
 event('conversation:subscribe', conversationEvent, async ({ conversationId }) => {
   const member = await membership(conversationId, user.id);
   if (!member || member.requestStatus) return { ok: false, error: 'CONVERSATION_FORBIDDEN' };
   await socket.join(`conversation:${conversationId}`);
   return { ok: true };
 });
 event('conversation:unsubscribe', conversationEvent, ({ conversationId }) => socket.leave(`conversation:${conversationId}`));
 event('message:send', conversationEvent.extend({ message: z.unknown() }), async ({ conversationId, message }) => {
   if (!(await setting('messaging_enabled'))) return { ok: false, error: 'MESSAGING_DISABLED' };
   return { ok: true, message: await createMessage(conversationId, user.id, message) };
 });
 event('message:typing', conversationEvent.extend({ active: z.boolean() }), async ({ conversationId, active }) => ({
   ok: await emitTyping(conversationId, user.id, active),
 }));
 event('room:subscribe', roomEvent, async ({ code }) => {
   const room = await getRoom(code.toUpperCase());
   if (!room?.players.some(player => player.id === user.id)) return;
   await socket.join(`room:${room.code}`);
   socket.emit('room:state', room);
 });
 event('room:unsubscribe', roomEvent, ({ code }) => socket.leave(`room:${code.toUpperCase()}`));
 socket.on("disconnect",async()=>{
   const current=userSockets.get(user.id);current?.delete(socket.id);
   const arcadeLeave=leaveArcade(user.id,socket.id);
   if(!current?.size){
     userSockets.delete(user.id);
     await redis.srem("presence:users",user.id);
     await emitMemberPresence(user.id,false);
   }
   await arcadeLeave;
   await broadcastPresence();
 });
});
const presenceInterval=setInterval(()=>{void broadcastPresence();},5000);presenceInterval.unref();app.addHook('onClose',async()=>{clearInterval(presenceInterval);clearTimeout(presenceTimer);});
const cleanupTimer=setInterval(()=>{void drainMediaCleanup().catch(()=>app.log.error('Media cleanup scheduling failed'));},60_000);
cleanupTimer.unref();app.addHook('onClose',async()=>clearInterval(cleanupTimer));
const matchCleanupTimer=setInterval(()=>{void interruptFailedMatches().catch(()=>app.log.error("Match failure cleanup failed"));},15000);matchCleanupTimer.unref();app.addHook("onClose",async()=>clearInterval(matchCleanupTimer));
const tournamentTimer=setInterval(()=>{void reviewTournamentDeadlines().catch(()=>app.log.error('Tournament deadline review failed'));},30000);
tournamentTimer.unref();app.addHook('onClose',async()=>clearInterval(tournamentTimer));
const sessionCleanup = setInterval(() => {
  void pool.query(`WITH expired AS (
    SELECT id FROM user_sessions WHERE expires_at < now()-interval '30 days'
    ORDER BY expires_at LIMIT 1000 FOR UPDATE SKIP LOCKED
  ) DELETE FROM user_sessions s USING expired WHERE s.id=expired.id`)
    .catch(() => app.log.warn("Expired session cleanup will retry"));
}, 60 * 60_000);
sessionCleanup.unref();
app.addHook("onClose", async () => clearInterval(sessionCleanup));
pool.on("error", () => app.log.warn("Idle PostgreSQL connection failed"));
redis.on("error", () => app.log.warn("Redis connection failed"));
let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    io.disconnectSockets(true);
    eventLoop.disable();
    void app.close().then(() => {
      redis.disconnect();
      return pool.end();
    }).catch(() => {
      app.log.error("Shutdown failed");
      process.exitCode = 1;
    });
  });
}
await app.listen({port,host:"0.0.0.0"});
void drainMediaCleanup().catch(()=>app.log.error('Media cleanup scheduling failed'));
