import { sql, type SQL } from "drizzle-orm";
import { db, redis } from "./db/clients.js";
import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import type { FastifyRequest } from "fastify";
import type { PlayerSummary } from "./services/roomService.js";
import { io } from "./services/roomService.js";

export type Tx = Pick<typeof db, "execute">;
export type Row = Record<string, any>;
export async function rows<T extends Row = Row>(q: SQL, tx: Tx = db) {
  return (await tx.execute<T>(q)).rows;
}
export async function one(q: SQL, tx: Tx = db) {
  return (await rows(q, tx))[0];
}
export class Problem extends Error {
  constructor(
    public status: number,
    public code: string,
    message = code.replaceAll("_", " "),
  ) {
    super(message);
  }
}
export function check(
  condition: unknown,
  status = 403,
  code = "FORBIDDEN",
): asserts condition {
  if (!condition) throw new Problem(status, code);
}
export const id = z.uuid(),
  param = z.object({ id }).strict(),
  name = z.string().trim().min(1).max(64);
export const username = z
  .object({ username: z.string().regex(/^[a-zA-Z0-9_.]{2,80}$/) })
  .strict();
export const media = z
  .url()
  .max(2048)
  .refine((s) => {
    if (!URL.canParse(s)) return false;
    const u = new URL(s);
    return (
      u.protocol === "https:" &&
      u.host === process.env.CDN_HOST &&
      !u.username &&
      !u.password
    );
  });
export const paging = {
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
};
export const page = z.object(paging).strict();
export const windowSql = (p: z.infer<typeof page>) =>
  sql` limit ${p.limit} offset ${p.offset}`;
export const key = (s: string) => createHash("sha256").update(s).digest("hex");
export async function limit(bucket: string, max: number, seconds = 60) {
  const ok = await redis.eval(
    `
 local k=KEYS[1]
 redis.call('zremrangebyscore',k,'-inf',ARGV[1]-ARGV[2]*1000)
 if redis.call('zcard',k)>=tonumber(ARGV[3]) then return 0 end
 redis.call('zadd',k,ARGV[1],ARGV[4])
 redis.call('expire',k,ARGV[2])
 return 1`,
    1,
    "rl:" + key(bucket),
    Date.now(),
    seconds,
    max,
    randomUUID(),
  );
  check(ok, 429, "RATE_LIMITED");
}
export type Identity = {
  sub: string;
  role: string;
  username: string;
  branchCode: string;
  yearNumber: number;
  jti: string;
  exp: number;
};
declare module "@fastify/jwt" {
  interface FastifyJWT {
    user: Identity;
  }
}
declare module "fastify" {
  interface FastifyRequest {
    player: PlayerSummary;
    division: string | null;
  }
}
export const privileged = (r: FastifyRequest) =>
  ["admin", "moderator"].includes(r.user.role);
export function role(r: FastifyRequest, ...roles: string[]) {
  check(roles.includes(r.user.role));
}
export const avatar = sql`case when u.use_gaming_avatar then coalesce(u.gaming_avatar_url,u.profile_picture_url) else u.profile_picture_url end`;
export const summary = sql`jsonb_build_object('id',u.id,'username',u.username,'displayName',u.display_name,'avatarUrl',${avatar},'flair',u.flair,
 'branchName',case when coalesce((u.privacy->>'showBranch')::boolean,true) then u.branch_name end,
 'yearLabel',case when coalesce((u.privacy->>'showYear')::boolean,true) then u.year_label end)`;
export function background(job: () => Promise<unknown>) {
  setImmediate(
    () => void job().catch(() => console.error("Background task failed")),
  );
}
export async function notify(userId: string, type: string, payload: Row) {
  const n = await one(
    sql`insert into notifications(user_id,type,payload) values(${userId},${type},${JSON.stringify(payload)}::jsonb) returning id,type,payload,created_at`,
  );
  io?.to("user:" + userId).emit("notification:new", n);
}
export async function cache(
  k: string,
  ttl: number,
  fn: () => Promise<unknown>,
) {
  const hit = await redis.get(k);
  if (hit) return JSON.parse(hit);
  const data = await fn();
  await redis.set(k, JSON.stringify(data), "EX", ttl);
  return data;
}
export const cursor = z.string().max(150).optional();
export function seek(value: string | undefined, expr: SQL) {
  if (!value) return sql``;
  const [score, date, uid] = z
    .tuple([z.coerce.number(), z.iso.datetime(), id])
    .parse(value.split("|"));
  return sql`and (${expr},t.created_at,t.id)<(${score},${date}::timestamptz,${uid}::uuid)`;
}
export function paged(items: Row[], size: number) {
  const last = items[size - 1];
  return {
    items: items
      .slice(0, size)
      .map(({ sort_key, cursor_time, ...item }) => item),
    nextCursor:
      items.length > size && last
        ? [last.sort_key, last.cursor_time, last.id].join("|")
        : null,
  };
}
