import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import { Server } from "socket.io";
import { z } from "zod";
import { pool, redis } from "./db/clients.js";
import {
  createRoom,
  getRoom,
  joinRoom,
  leaveRoom,
  leaveCurrent,
  listRooms,
  presenceSnapshot,
  quickMatch,
  setIO,
  setReady,
  startRoom,
  summary,
  gameList,
  type PlayerSummary,
} from "./services/roomService.js";
import {
  handleChessDisconnect,
  initMatchFromHandoff,
  registerChessHandlers,
  startChessClockTicker,
} from "./services/chessService.js";

import helmet from "@fastify/helmet";
import cookie from "@fastify/cookie";
import { createAdapter } from "@socket.io/redis-adapter";
import { authRoutes, identity } from "./auth.js";
import { Problem, check, id, limit, page } from "./core.js";
import { social } from "./social.js";
import { chat, membership, send } from "./chat.js";
import { people } from "./people.js";
import { scores } from "./scores.js";
const env = z
  .object({
    JWT_SECRET: z.string().min(32),
    APP_ORIGINS: z
      .string()
      .transform((s) => s.split(",").map((v) => new URL(v.trim()).origin)),
    DATABASE_URL: z.url(),
    CDN_HOST: z.string().min(3),
  })
  .parse(process.env);
const app = Fastify({
  trustProxy: (_address, hop) => hop === 0,
  bodyLimit: 1048576,
  disableRequestLogging: true,
  logger: {
    redact: ["req", "res", "err", "password", "email", "token", "headers"],
  },
});
const port = Number(process.env.PORT ?? 3000);
const origins = env.APP_ORIGINS;
await app.register(helmet, {
  frameguard: { action: "deny" },
  referrerPolicy: { policy: "no-referrer" },
});
await app.register(cookie);
app.addHook("onRequest", async (r) => {
  check(
    !r.headers.origin || origins.includes(r.headers.origin),
    403,
    "ORIGIN_DENIED",
  );
});
await app.register(cors, {
  origin: origins,
  credentials: true,
  methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
});
await app.register(jwt, {
  secret: env.JWT_SECRET,
  sign: { algorithm: "HS256", expiresIn: "15m" },
  verify: { algorithms: ["HS256"] },
});
const io = new Server(app.server, {
  cors: { origin: origins, credentials: true },
  allowRequest: (r, cb) =>
    cb(null, !r.headers.origin || origins.includes(r.headers.origin)),
});
const sub = redis.duplicate();
io.adapter(createAdapter(redis, sub));
setIO(io);
startChessClockTicker(io);
const code = z
  .string()
  .regex(/^[a-zA-Z0-9]{6}$/)
  .transform((v) => v.toUpperCase());
const roomParams = z.object({ code }).strict();
const gameId = z.string().regex(/^[a-z0-9_-]{1,40}$/);
const empty = z.object({}).strict();
const publicRoutes = [
  "/api/health",
  "/api/games",
  "/api/auth/login",
  "/api/auth/register",
  "/api/auth/refresh",
];
app.addHook("preHandler", async (r) => {
  const path = r.routeOptions.url ?? "";
  if (path === "/api/health") {
    empty.parse(r.query);
    if (redis.status === "ready") await limit("health:" + r.ip, 300);
    return;
  }
  if (r.method === "OPTIONS") return;
  if (!publicRoutes.includes(path)) {
    const auth = r.headers.authorization;
    check(auth?.startsWith("Bearer "), 401, "UNAUTHORIZED");
    Object.assign(r, await identity(app, auth!.slice(7)));
    await limit(
      (r.method === "GET" ? "read:" : "write:") + r.user.sub,
      r.method === "GET" ? 360 : 150,
    );
    if (
      (path === "/api/rooms" && r.method === "POST") ||
      path === "/api/matchmaking/quick"
    )
      await limit("rooms:" + r.user.sub, 20);
  } else await limit("public:" + r.ip, 1200);

  if (
    path.includes("/moderation/") &&
    r.method === "GET" &&
    path.endsWith("/author")
  )
    empty.parse(r.query);
  if (!path.includes(":")) empty.parse(r.params);
  if (
    r.method !== "GET" ||
    publicRoutes.includes(path) ||
    [
      "/api/me",
      "/api/auth/me",
      "/api/profile/me",
      "/api/posts/:id",
      "/api/rooms/code/:code",
      "/api/confessions/top-today",
      "/api/profile/:username",
      "/api/users/:username/stats",
    ].includes(path)
  )
    empty.parse(r.query);
  if (
    r.method === "DELETE" ||
    /\/(leave|join|ready|start|read|accept|decline|cancel|hide|remove|read-all|logout)$/.test(
      path,
    )
  )
    empty.parse(r.body ?? {});
});
app.setNotFoundHandler((_r, reply) =>
  reply.code(404).send({ error: { code: "NOT_FOUND", message: "Not found" } }),
);
app.setErrorHandler(
  (e: Error & { statusCode?: number; cause?: { code?: string } }, r, reply) => {
    const pg = e.cause?.code;
    const p =
      e instanceof Problem
        ? e
        : e instanceof z.ZodError || pg === "23503"
          ? new Problem(400, "INVALID_INPUT")
          : pg === "23505"
            ? new Problem(409, "CONFLICT")
            : e.statusCode && e.statusCode < 500
              ? new Problem(e.statusCode, "INVALID_REQUEST")
              : new Problem(500, "INTERNAL_ERROR");
    if (p.status >= 500)
      app.log.error(
        { route: r.routeOptions.url, requestId: r.id, code: pg },
        "Request failed",
      );
    reply.code(p.status).send({ error: { code: p.code, message: p.message } });
  },
);
authRoutes(app);
social(app);
chat(app);
people(app);
scores(app);
type AuthRequest = FastifyRequest;

function failure(error: unknown, reply: FastifyReply) {
  const m = error instanceof Error ? error.message : "INTERNAL_ERROR";
  const map: Record<string, [number, string]> = {
    ROOM_NOT_FOUND: [404, "Room not found or expired."],
    ROOM_STARTED: [409, "That room has already started."],
    ROOM_PRIVATE: [403, "Use the exact room code to join this private room."],
    ROOM_FULL: [409, "That room is full."],
    HOST_ONLY: [403, "Only the host can start the match."],
    NOT_IN_ROOM: [403, "You are not in this room."],
    HOST_ALWAYS_READY: [400, "The host is ready automatically."],
    PLAYERS_NOT_READY: [409, "Wait for every player to ready up."],
    GAME_UNAVAILABLE: [404, "That game is not available yet."],
    INVALID_INPUT: [400, "Check the supplied values."],
    CODE_GENERATION_FAILED: [500, "Could not create a room code."],
  };
  const [status, message] = (Object.hasOwn(map, m) ? map[m] : null) ?? [
    500,
    "Something went wrong.",
  ];
  return reply.code(status).send({
    error: { code: Object.hasOwn(map, m) ? m : "INTERNAL_ERROR", message },
  });
}
const createSchema = z
  .object({
    gameId,
    map: z.string().min(1).max(40),
    mode: z.string().min(1).max(24),
    visibility: z.enum(["public", "private"]),
    maxPlayers: z.number().int().min(2).max(8),
  })
  .strict();
app.get("/api/health", async (_req, reply) => {
  let r = false,
    d = false;
  try {
    await redis.ping();
    r = true;
  } catch {}
  try {
    await pool.query("SELECT 1");
    d = true;
  } catch {}
  return reply.code(r && d && sub.status === "ready" ? 200 : 503).send({
    ok: r && d && sub.status === "ready",
    sockets: sub.status === "ready",
    redis: r,
    db: d,
  });
});
app.get("/api/games", async () => gameList);
app.get("/api/me", async (req: AuthRequest) => req.player);
app.get("/api/rooms", async (req) => {
  const q = page
    .extend({
      gameId: gameId.optional(),
      limit: z.coerce.number().int().min(1).max(50).default(10),
    })
    .parse(req.query);
  return { rooms: await listRooms(q.gameId ?? "", q.offset, q.limit) };
});
app.get("/api/rooms/code/:code", async (req, reply) => {
  const room = await getRoom(roomParams.parse(req.params).code);
  return (
    room ??
    reply.code(404).send({
      error: {
        code: "ROOM_NOT_FOUND",
        message: "Room not found or expired.",
      },
    })
  );
});
app.post("/api/rooms", async (req: AuthRequest, reply) => {
  const p = createSchema.safeParse(req.body);
  if (!p.success) return failure(new Error("INVALID_INPUT"), reply);
  try {
    const game = gameList.find((g) => g.id === p.data.gameId);
    if (
      !game ||
      game.status !== "active" ||
      p.data.maxPlayers > game.maxPlayers ||
      (game.maps.length > 0 && !game.maps.includes(p.data.map)) ||
      !game.modes.includes(p.data.mode)
    )
      return failure(new Error("INVALID_INPUT"), reply);
    const room = await createRoom(req.player, p.data);
    if (room.visibility === "public")
      io.emit("room:created", { room: summary(room) });
    return room;
  } catch (e) {
    return failure(e, reply);
  }
});
app.post("/api/rooms/:code/join", async (req: AuthRequest, reply) => {
  try {
    const room = await joinRoom(roomParams.parse(req.params).code, req.player);
    io.to(`room:${room.code}`).emit("room:state", room);
    return room;
  } catch (e) {
    return failure(e, reply);
  }
});
app.post("/api/rooms/:code/leave", async (req: AuthRequest, reply) => {
  try {
    return await leaveRoom(roomParams.parse(req.params).code, req.player.id);
  } catch (e) {
    return failure(e, reply);
  }
});
app.post("/api/rooms/:code/ready", async (req: AuthRequest, reply) => {
  try {
    return await setReady(roomParams.parse(req.params).code, req.player.id);
  } catch (e) {
    return failure(e, reply);
  }
});
app.post("/api/rooms/:code/start", async (req: AuthRequest, reply) => {
  try {
    const handoff = await startRoom(roomParams.parse(req.params).code, req.player.id);
    await initMatchFromHandoff(handoff);
    return handoff;
  } catch (e) {
    return failure(e, reply);
  }
});
app.post("/api/matchmaking/quick", async (req: AuthRequest, reply) => {
  const p = z.object({ gameId }).strict().safeParse(req.body);
  if (!p.success) return failure(new Error("INVALID_INPUT"), reply);
  try {
    const out = await quickMatch(req.player, p.data.gameId);
    if (out.joined.players.length === 1)
      io.emit("room:created", { room: out.room });
    return out;
  } catch (e) {
    return failure(e, reply);
  }
});
let timer: NodeJS.Timeout | undefined;
function broadcastPresence() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = undefined;
    void presenceSnapshot()
      .then((data) => io.emit("presence:update", data))
      .catch(() => {});
  }, 1000);
}
// Reconcile stale presence after restarts across Redis adapter instances.
async function syncPresence() {
  const connected = new Set(
    (await io.fetchSockets()).map((s) => s.data.player.id as string),
  );
  const stale = (await redis.smembers("presence:users")).filter(
    (id) => !connected.has(id),
  );
  if (stale.length) await redis.srem("presence:users", ...stale);
}
await syncPresence();
io.use(async (socket, next) => {
  try {
    await limit(
      "connect:" +
        (socket.handshake.headers["x-real-ip"] ?? socket.handshake.address),
      300,
    );
    const token = z.string().max(2048).parse(socket.handshake.auth?.token);
    const { player, user, family } = await identity(app, token);
    socket.data = { player, user, family };
    next();
  } catch {
    next(new Error("unauthorized"));
  }
});
io.on("connection", (socket) => {
  const user = socket.data.player as PlayerSummary,
    uid = user.id,
    room = "user:" + uid;
  const expires = setTimeout(
    () => socket.disconnect(true),
    Math.max(0, socket.data.user.exp * 1000 - Date.now()),
  );
  void socket.join([
    room,
    "session:" + socket.data.user.jti,
    "family:" + socket.data.family,
  ]);
  void redis
    .sadd("presence:users", uid)
    .then(broadcastPresence)
    .catch(() => socket.disconnect());
  function event(
    eventName: string,
    handler: (payload: unknown) => Promise<unknown>,
  ) {
    socket.on(eventName, async (payload, ack) => {
      try {
        await limit(
          "socket:" + eventName + socket.id,
          eventName === "rtc:signal" ? 9000 : 180,
        );
        const data = await handler(payload);
        if (typeof ack === "function") ack({ ok: true, data });
      } catch {
        if (typeof ack === "function")
          ack({
            ok: false,
            error: { code: "REJECTED", message: "Event rejected" },
          });
      }
    });
  }
  const roomSchema = z.object({ code }).strict();
  event("room:subscribe", async (payload) => {
    const current = await getRoom(roomSchema.parse(payload).code);
    check(current?.players.some((p) => p.id === uid));
    await socket.join("room:" + current!.code);
    socket.emit("room:state", current);
  });
  event("room:unsubscribe", async (payload) =>
    socket.leave("room:" + roomSchema.parse(payload).code),
  );
  event("rtc:signal", async (payload) => {
    const b = roomSchema
      .extend({
        targetUserId: id,
        signal: z
          .object({
            kind: z.enum(["hello", "offer", "answer", "candidate", "packet"]),
          })
          .passthrough(),
      })
      .parse(payload);
    const current = await getRoom(b.code);
    check(
      current?.players.some((p) => p.id === uid) &&
        current.players.some((p) => p.id === b.targetUserId),
    );
    io.to("user:" + b.targetUserId).emit("rtc:signal", {
      fromUserId: uid,
      signal: b.signal,
    });
  });
  const conversation = z.object({ conversationId: id }).strict();
  event("conversation:join", async (payload) => {
    const cid = conversation.parse(payload).conversationId;
    await membership(cid, uid);
    await socket.join("conversation:" + cid);
  });
  event("message:send", async (payload) => {
    const { conversationId, ...body } = conversation
      .passthrough()
      .parse(payload);
    await limit("send:" + socket.id, 60);
    return send(conversationId, uid, body);
  });
  registerChessHandlers(io, socket, user);
  socket.on("disconnect", () => {
    clearTimeout(expires);
    void io
      .in(room)
      .fetchSockets()
      .then(async (sockets) => {
        if (sockets.length) return;
        await redis.srem("presence:users", uid);
        await leaveCurrent(uid);
        await handleChessDisconnect(io, uid);
        broadcastPresence();
      })
      .catch(() => {});
  });
});
await app.listen({ port, host: "0.0.0.0" });
