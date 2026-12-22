import { randomBytes, randomUUID } from "node:crypto";
import { hash, verify, Algorithm } from "@node-rs/argon2";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { PoolClient } from "pg";
import { pool } from "./db/clients.js";

export const branches = ["it", "ce", "extc", "mech", "civil", "electrical", "aids", "ecs"] as const;
const emailPattern = /^([a-z][a-z0-9]*)\.([a-z][a-z0-9]*)_([a-z]+)_(20\d{2})@tsdcem\.ac\.in$/;
export function parseCollegeEmail(email: string) {
  const match = emailPattern.exec(email);
  if (!match || !branches.includes(match[3] as typeof branches[number])) return null;
  return { firstName: match[1]!, lastName: match[2]!, branch: match[3]!, admissionYear: Number(match[4]) };
}
export const digest = (value: string) => hash(value, { algorithm: Algorithm.Argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
const dummy = await digest(randomUUID());
export async function verifyCredentials(password: string, stored?: string) { return (await verify(stored ?? dummy, password)) && Boolean(stored); }
const passwordRule = z.string().refine(value => Array.from(value).length >= 8 && Array.from(value).length <= 256);
const visibleRule = z.string().min(3).max(20).regex(/^\S(?:.*\S)?$/).refine(v => !["admin", "moderator", "anonymous", "player"].includes(v.toLowerCase()));
const nameRule = z.string().trim().min(2).max(80);
type Account = { id: string; username: string; name: string | null; visibleName: string | null; avatarUrl: string; flair: string | null };
const selectAccount = 'SELECT id, (\'student_\'||left(replace(id::text,\'-\',\'\'),8)) AS username, name, visible_name AS "visibleName", avatar_url AS "avatarUrl", flair FROM users WHERE id=$1';
const cookie = { path: "/api/auth", httpOnly: true, sameSite: "strict" as const, secure: process.env.NODE_ENV === "production" };

async function issue(app: FastifyInstance, reply: FastifyReply, account: Account, family = randomUUID(), client?: PoolClient) {
  const sessionId = randomUUID(), secret = randomBytes(64).toString("base64url");
  await (client??pool).query("INSERT INTO user_sessions(id,user_id,family_id,refresh_token_hash,expires_at) VALUES($1,$2,$3,$4,now()+interval '7 days')", [sessionId, account.id, family, await digest(secret)]);
  const token = app.jwt.sign({ id: account.id, jti: sessionId });
  reply.header("Cache-Control", "no-store").setCookie("refresh", `${sessionId}.${secret}`, { ...cookie, maxAge: 604800 });
  return { token, user: account };
}
function error(reply: FastifyReply, status: number, code: string, field?: string) { return reply.code(status).send({ error: { code, message: field ? `Invalid ${field}.` : code.replaceAll("_", " "), field } }); }
export async function session(app: FastifyInstance, request: FastifyRequest): Promise<Account | null> {
  try {
    const claims = await request.jwtVerify<{ id?: string; sub?: string; jti: string }>();
    const result = await pool.query(`${selectAccount} AND EXISTS (SELECT 1 FROM user_sessions s WHERE s.id=$2 AND s.user_id=users.id AND s.revoked_at IS NULL AND s.expires_at>now())`, [claims.id??claims.sub, claims.jti]);
    return result.rows[0] ?? null;
  } catch { return null; }
}
export function authRoutes(app: FastifyInstance) {
  app.post("/api/auth/register", async (request, reply) => {
    const parsed = z.object({ email: z.string(), password: passwordRule, name: nameRule, visibleName: visibleRule }).safeParse(request.body);
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path[0]?.toString() ?? "input";
      if (field === "password") return reply.code(400).send({ error: { code: "INVALID_FIELD", field, message: Array.from((request.body as {password?:string})?.password ?? "").length > 256 ? "Password must be at most 256 characters." : "Password must be at least 8 characters." } });
      return error(reply, 400, "INVALID_FIELD", field);
    }
    const data = parsed.data, student = parseCollegeEmail(data.email);
    if (!student) return error(reply, 400, "INVALID_COLLEGE_EMAIL", "email");
    const username = `student_${randomBytes(8).toString("hex")}`;
    try {
      const result = await pool.query(`INSERT INTO users(email,username,name,first_name,last_name,branch,admission_year,password_hash,visible_name,avatar_url)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
        [data.email, username, data.name, student.firstName, student.lastName, student.branch, student.admissionYear, await digest(data.password), data.visibleName, `https://api.dicebear.com/7.x/pixel-art/svg?seed=${encodeURIComponent(username)}`]);
      const account = await pool.query(selectAccount, [result.rows[0].id]);
      return issue(app, reply, account.rows[0]);
    } catch (e: any) { if (e?.code === "23505") return error(reply, 409, "ACCOUNT_CONFLICT", "email"); throw e; }
  });
  app.post("/api/auth/login", async (request, reply) => {
    const parsed = z.object({ email: z.string(), password: z.string() }).safeParse(request.body);
    if (!parsed.success || !parseCollegeEmail(parsed.data.email)) return error(reply, 400, "INVALID_COLLEGE_EMAIL", "email");
    const result = await pool.query(`SELECT id,('student_'||left(replace(id::text,'-',''),8)) AS username,name,visible_name AS "visibleName",avatar_url AS "avatarUrl",flair,password_hash FROM users WHERE email=$1`, [parsed.data.email]);
    const row = result.rows[0];
    if (!await verifyCredentials(parsed.data.password, row?.password_hash)) return error(reply, 401, "INVALID_CREDENTIALS");
    const { password_hash: _, ...account } = row;
    return issue(app, reply, account);
  });
  app.post("/api/auth/refresh", async (request, reply) => {
    const token = request.cookies.refresh;
    const [sid, secret] = token?.split(".") ?? [];
    if (!sid || !secret) return error(reply, 401, "INVALID_REFRESH");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query("SELECT s.*,u.id AS uid FROM user_sessions s JOIN users u ON u.id=s.user_id WHERE s.id=$1 FOR UPDATE OF u", [sid]);
      const old = found.rows[0];
      if (!old || !await verifyCredentials(secret, old.refresh_token_hash)) { await client.query("ROLLBACK"); return error(reply, 401, "INVALID_REFRESH"); }
      if (old.revoked_at || new Date(old.expires_at).getTime() <= Date.now()) { await client.query("UPDATE user_sessions SET revoked_at=now() WHERE family_id=$1", [old.family_id]); await client.query("COMMIT"); return error(reply, 401, "INVALID_REFRESH"); }
      await client.query("UPDATE user_sessions SET revoked_at=now() WHERE id=$1", [sid]);
      const account = await client.query(selectAccount, [old.uid]);
      const result = await issue(app, reply, account.rows[0], old.family_id, client);
      await client.query("COMMIT");
      return result;
    } catch (e) { await client.query("ROLLBACK"); throw e; }
    finally { client.release(); }
  });
  app.post("/api/auth/logout", async (request, reply) => {
    const claims = await request.jwtVerify<{ id?: string; sub?: string; jti: string }>();
    await pool.query("UPDATE user_sessions SET revoked_at=now() WHERE user_id=$1 AND family_id=(SELECT family_id FROM user_sessions WHERE id=$2)", [claims.id??claims.sub, claims.jti]);
    reply.clearCookie("refresh", cookie);
    return { ok: true };
  });
  app.patch("/api/auth/me", async (request, reply) => {
    const account = await session(app, request);
    if (!account) return error(reply, 401, "UNAUTHORIZED");
    const parsed = z.object({ name: nameRule, visibleName: visibleRule }).safeParse(request.body);
    if (!parsed.success) return error(reply, 400, "INVALID_FIELD", parsed.error.issues[0]?.path[0]?.toString() ?? "input");
    const result = await pool.query(`UPDATE users SET name=$2,visible_name=$3 WHERE id=$1 RETURNING id,username,name,visible_name AS "visibleName",avatar_url AS "avatarUrl",flair`, [account.id, parsed.data.name, parsed.data.visibleName]);
    return result.rows[0];
  });
}
