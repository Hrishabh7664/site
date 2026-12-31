import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { hash, verify, Algorithm } from "@node-rs/argon2";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { PoolClient } from "pg";
import { pool, redis } from "./db/clients.js";
import { challengeSecret, collegeDomains, jwtSecret } from "./config.js";
import { mailer } from "./services/mailer.js";
import { otpEmail, type EmailPurpose } from './services/otpEmail.js';
import { createWithGeneratedVisibleName, isVisibleNameConflict, realNameFromCollegeEmail } from './services/studentIdentity.js';
import { autoJoinDefaults } from "./services/communityService.js";
import {setting} from './platformPolicy.js';
import {bannedEmailDigest,lockRegistrationEmail} from './services/deletedAccountBans.js';

export const branches = ["it", "ce", "extc", "mech", "civil", "electrical", "aids", "ecs"] as const;
const emailPattern = /^([a-z][a-z0-9]*)\.([a-z][a-z0-9]*)_([a-z]+)_(20\d{2})@([a-z0-9.-]+)$/;
const campusHeadPattern = /^([a-z][a-z0-9]*)(?:\.([a-z][a-z0-9]*))?@tsdcem\.ac\.in$/;
export function parseCollegeEmail(email: string) {
  const match = emailPattern.exec(email);
  if (match && branches.includes(match[3] as typeof branches[number]) && collegeDomains.includes(match[5]!))
    return { kind:'student' as const,firstName:match[1]!,lastName:match[2]!,branch:match[3]!,admissionYear:Number(match[4]) };
  const head=campusHeadPattern.exec(email);
  if(head&&collegeDomains.includes('tsdcem.ac.in'))
    return { kind:'campus_head' as const,firstName:head[1]!,lastName:head[2]??null,branch:null,admissionYear:null };
  return null;
}
export const digest = (value: string) => hash(value, { algorithm: Algorithm.Argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
const dummy = await digest(randomUUID());
export async function verifyCredentials(password: string, stored?: string) { return (await verify(stored ?? dummy, password)) && Boolean(stored); }
const passwordRule = z.string().refine(value => Array.from(value).length >= 8 && Array.from(value).length <= 256);
const visibleRule = z.string().min(3).max(20).regex(/^\S(?:.*\S)?$/).refine(v => !["admin", "moderator", "anonymous", "player"].includes(v.toLowerCase()));
const nameRule = z.string().trim().min(2).max(80);
type Account = { id: string; username: string; name: string | null; visibleName: string | null; avatarUrl: string; flair: string | null };
const selectAccount = 'SELECT id, (\'student_\'||left(replace(id::text,\'-\',\'\'),8)) AS username, name, visible_name AS "visibleName", avatar_url AS "avatarUrl", guild_primary_flair(id,flair) AS flair FROM users WHERE id=$1';
const cookie = { path: "/api/auth", httpOnly: true, sameSite: "strict" as const, secure: process.env.NODE_ENV === "production" };
type Purpose = EmailPurpose;
const challengeHash = (userId: string, purpose: Purpose, code: string) => createHmac("sha256", challengeSecret || jwtSecret).update(`${userId}:${purpose}:${code}`).digest("hex");
const throttleKey = (value: string) => createHash("sha256").update(value).digest("hex");
async function limited(request: FastifyRequest, reply: FastifyReply, action: string, identity: string, max: number, seconds: number) {
  max*=Number(await setting('auth_rate_multiplier'));
  const limits=identity==='ip'?[{key:`auth:rate:${action}:ip:${throttleKey(request.ip)}`,max}]:[
    {key:`auth:rate:${action}:ip:${throttleKey(request.ip)}`,max:Math.max(max*10,60)},
    {key:`auth:rate:${action}:account:${throttleKey(identity)}`,max}
  ];
  let exceeded=false;
  for(const limit of limits){const count=await redis.incr(limit.key);if(count===1)await redis.expire(limit.key,seconds);if(count>limit.max)exceeded=true;}
  if (exceeded) { reply.code(429).send({ error: { code: "RATE_LIMITED", message: "Please wait before trying again." } }); return true; }
  return false;
}
class EmailDeliveryError extends Error{constructor(){super('EMAIL_DELIVERY_FAILED');}}
function deliveryFailure(reply:FastifyReply){return reply.code(503).send({error:{code:'EMAIL_DELIVERY_FAILED',message:'The email service could not send a code. Please try again.'}});}
async function sendChallenge(userId: string, email: string, purpose: Purpose): Promise<"sent" | "cooldown"> {
  const client=await pool.connect();try{
    await client.query('BEGIN');await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[userId]);
    const recent=await client.query("SELECT 1 FROM auth_challenges WHERE user_id=$1 AND purpose=$2 AND created_at>now()-interval '60 seconds' LIMIT 1",[userId,purpose]);
    if(recent.rowCount){await client.query('ROLLBACK');return 'cooldown';}
    const code=String(randomInt(0,1000000)).padStart(6,'0');
    const created=await client.query("INSERT INTO auth_challenges(user_id,purpose,code_hash,expires_at) VALUES($1,$2,$3,now()+interval '5 minutes') RETURNING id",[userId,purpose,challengeHash(userId,purpose,code)]);
    const message=otpEmail(purpose,code);
    try{await mailer.send(email,message.subject,message.text,message.html);}catch{throw new EmailDeliveryError();}
    await client.query('UPDATE auth_challenges SET consumed_at=now() WHERE user_id=$1 AND purpose=$2 AND id<>$3 AND consumed_at IS NULL',[userId,purpose,created.rows[0].id]);
    await client.query('COMMIT');return 'sent';
  }catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}
}
async function consumeChallenge(userId: string, purpose: Purpose, code: string, client: PoolClient):Promise<'valid'|'invalid'|'expired'> {
  const found = await client.query("SELECT id,code_hash,expires_at,attempts FROM auth_challenges WHERE user_id=$1 AND purpose=$2 AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1 FOR UPDATE", [userId, purpose]);
  const row = found.rows[0];
  if (!row || row.attempts >= 5) return 'invalid';
  if(new Date(row.expires_at).getTime()<=Date.now())return 'expired';
  const expected = Buffer.from(row.code_hash, "hex"), actual = Buffer.from(challengeHash(userId, purpose, code), "hex");
  if (!timingSafeEqual(expected, actual)) {
    await client.query("UPDATE auth_challenges SET attempts=attempts+1 WHERE id=$1", [row.id]);
    return 'invalid';
  }
  await client.query("UPDATE auth_challenges SET consumed_at=now() WHERE id=$1", [row.id]);
  return 'valid';
}

export async function issue(app: FastifyInstance, reply: FastifyReply, account: Account, family = randomUUID(), client?: PoolClient) {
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
    const result = await pool.query(`${selectAccount} AND banned_at IS NULL AND (suspended_until IS NULL OR suspended_until<=now()) AND (email_verified_at IS NOT NULL OR access_approved_at IS NOT NULL) AND EXISTS (SELECT 1 FROM user_sessions s WHERE s.id=$2 AND s.user_id=users.id AND s.revoked_at IS NULL AND s.expires_at>now())`, [claims.id??claims.sub, claims.jti]);
    return result.rows[0] ?? null;
  } catch { return null; }
}
export function authRoutes(app: FastifyInstance) {
  app.post("/api/auth/register", async (request, reply) => {
    if (await limited(request, reply, "register", "ip", 30, 3600)) return;
    const parsed = z.object({ email: z.string(), password: passwordRule }).safeParse(request.body);
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path[0]?.toString() ?? "input";
      if (field === "password") return reply.code(400).send({ error: { code: "INVALID_FIELD", field, message: Array.from((request.body as {password?:string})?.password ?? "").length > 256 ? "Password must be at most 256 characters." : "Password must be at least 8 characters." } });
      return error(reply, 400, "INVALID_FIELD", field);
    }
    const data = parsed.data, identity = parseCollegeEmail(data.email);
    if (!identity) return error(reply, 400, "INVALID_COLLEGE_EMAIL", "email");
    const name = realNameFromCollegeEmail(identity.firstName, identity.lastName??undefined);
    const [firstName, lastName] = name.split(' ');
    const passwordHash = await digest(data.password);
    let userId: string;
    try {
      userId = await createWithGeneratedVisibleName(async visibleName => {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          await lockRegistrationEmail(client,data.email);
          const blocked = await client.query('SELECT 1 FROM deleted_account_bans WHERE email_digest=$1',[bannedEmailDigest(data.email)]);
          if (blocked.rowCount) throw new Error('ACCOUNT_CONFLICT');
        const username = `student_${randomBytes(8).toString('hex')}`;
        const result = await client.query(`INSERT INTO users(email,username,name,first_name,last_name,branch,admission_year,password_hash,visible_name,avatar_url,privacy_profile,flair)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'college',$11) RETURNING id`,
          [data.email, username, name, firstName, lastName??null, identity.branch, identity.admissionYear, passwordHash, visibleName, `https://api.dicebear.com/7.x/pixel-art/svg?seed=${encodeURIComponent(username)}`,identity.kind==='campus_head'?'Campus Head':null]);
          await client.query('COMMIT');
          return result.rows[0].id as string;
        } catch (cause) {
          await client.query('ROLLBACK');
          throw cause;
        } finally { client.release(); }
      });
    } catch (cause: any) {
      if (cause?.message === 'ACCOUNT_CONFLICT' || cause?.code === '23505' && ['users_email_key', 'users_email_unique_idx'].includes(cause.constraint)) return error(reply, 409, 'ACCOUNT_CONFLICT', 'email');
      if (cause?.message === 'VISIBLE_NAME_UNAVAILABLE') return reply.code(503).send({ error: { code: 'VISIBLE_NAME_UNAVAILABLE', message: 'Could not create a unique visible name. Please try again.' } });
      throw cause;
    }
    try {
      await sendChallenge(userId, data.email, 'verify_email');
      return reply.code(202).send({ pendingVerification: true, email: data.email });
    } catch (cause) { if (cause instanceof EmailDeliveryError) return deliveryFailure(reply); throw cause; }
  });
  app.post("/api/auth/login", async (request, reply) => {
    const parsed = z.object({ email: z.string(), password: z.string() }).safeParse(request.body);
    if (!parsed.success || !parseCollegeEmail(parsed.data.email)) return error(reply, 400, "INVALID_COLLEGE_EMAIL", "email");
    if (await limited(request, reply, "login", parsed.data.email, 10, 900)) return;
    const result = await pool.query(`SELECT id,('student_'||left(replace(id::text,'-',''),8)) AS username,name,visible_name AS "visibleName",avatar_url AS "avatarUrl",guild_primary_flair(id,flair) AS flair,password_hash,email_verified_at,access_approved_at,banned_at,suspended_until FROM users WHERE email=$1`, [parsed.data.email]);
    const row = result.rows[0];
    if (!await verifyCredentials(parsed.data.password, row?.password_hash)) return error(reply, 401, "INVALID_CREDENTIALS");
    if (!row.email_verified_at && !row.access_approved_at) return error(reply, 403, "EMAIL_VERIFICATION_REQUIRED");
    if(row.banned_at||row.suspended_until&&new Date(row.suspended_until).getTime()>Date.now())return error(reply,403,'ACCOUNT_RESTRICTED');
    const { password_hash: _, email_verified_at: _verified, access_approved_at: _approved,banned_at:_banned,suspended_until:_suspended, ...account } = row;
    return issue(app, reply, account);
  });
  app.post("/api/auth/verification/resend", async (request, reply) => {
    const parsed = z.object({ email: z.string() }).safeParse(request.body);
    if (!parsed.success || !parseCollegeEmail(parsed.data.email)) return error(reply, 400, "INVALID_COLLEGE_EMAIL", "email");
    if (await limited(request, reply, "resend", parsed.data.email, 5, 3600)) return;
    const found = await pool.query("SELECT id,email_verified_at,access_approved_at FROM users WHERE email=$1", [parsed.data.email]);
    const user = found.rows[0];
    if (!user || user.email_verified_at || user.access_approved_at) return { ok: true };
    try{if (await sendChallenge(user.id, parsed.data.email, "verify_email") === "cooldown") return error(reply, 429, "RESEND_COOLDOWN");}
    catch(cause){if(cause instanceof EmailDeliveryError)return deliveryFailure(reply);throw cause;}
    return { ok: true };
  });
  app.post("/api/auth/verification/confirm", async (request, reply) => {
    const parsed = z.object({ email: z.string(), code: z.string().regex(/^\d{6}$/) }).safeParse(request.body);
    if (!parsed.success || !parseCollegeEmail(parsed.data.email)) return error(reply, 400, "INVALID_FIELD", "code");
    if (await limited(request, reply, "verify", parsed.data.email, 12, 900)) return;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query("SELECT id,branch,admission_year FROM users WHERE email=$1 FOR UPDATE", [parsed.data.email]);
      const user = found.rows[0];
      const outcome=user?await consumeChallenge(user.id,'verify_email',parsed.data.code,client):'invalid';
      if(outcome!=='valid'){
        await client.query("COMMIT");
        return error(reply,400,outcome==='expired'?'CODE_EXPIRED':'INVALID_OR_EXPIRED_CODE');
      }
      await client.query("UPDATE users SET email_verified_at=now() WHERE id=$1", [user.id]);
      await autoJoinDefaults(user.id, user.branch, user.admission_year, client);
      const account = await client.query(selectAccount, [user.id]);
      const result = await issue(app, reply, account.rows[0], randomUUID(), client);
      await client.query("COMMIT");
      return result;
    } catch (e) { await client.query("ROLLBACK"); throw e; }
    finally { client.release(); }
  });
  app.post("/api/auth/recovery/request", async (request, reply) => {
    const parsed = z.object({ email: z.string() }).safeParse(request.body);
    if (!parsed.success || !parseCollegeEmail(parsed.data.email)) return error(reply, 400, "INVALID_COLLEGE_EMAIL", "email");
    if (await limited(request, reply, "recover", parsed.data.email, 5, 3600)) return;
    const found = await pool.query("SELECT id FROM users WHERE email=$1", [parsed.data.email]);
    if(found.rows[0])try{await sendChallenge(found.rows[0].id,parsed.data.email,'recover_password');}
    catch(cause){if(cause instanceof EmailDeliveryError)return deliveryFailure(reply);throw cause;}
    return { ok: true };
  });
  app.post("/api/auth/recovery/complete", async (request, reply) => {
    const parsed = z.object({ email: z.string(), code: z.string().regex(/^\d{6}$/), password: passwordRule }).safeParse(request.body);
    if (!parsed.success || !parseCollegeEmail(parsed.data.email)) return error(reply, 400, "INVALID_FIELD", parsed.success ? "email" : parsed.error.issues[0]?.path[0]?.toString());
    if (await limited(request, reply, "reset", parsed.data.email, 12, 900)) return;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query("SELECT id FROM users WHERE email=$1 FOR UPDATE", [parsed.data.email]);
      const user = found.rows[0];
      const outcome=user?await consumeChallenge(user.id,'recover_password',parsed.data.code,client):'invalid';
      if(outcome!=='valid'){
        await client.query("COMMIT");
        return error(reply, 400, "INVALID_OR_EXPIRED_CODE");
      }
      await client.query("UPDATE users SET password_hash=$2 WHERE id=$1", [user.id, await digest(parsed.data.password)]);
      await client.query("UPDATE user_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL", [user.id]);
      await client.query("COMMIT");
      return { ok: true };
    } catch (e) { await client.query("ROLLBACK"); throw e; }
    finally { client.release(); }
  });
  app.post('/api/auth/appeals/request',async(request,reply)=>{
    const parsed=z.object({email:z.string().trim().toLowerCase()}).strict().safeParse(request.body);
    if(!parsed.success||!parseCollegeEmail(parsed.data.email))return error(reply,400,'INVALID_COLLEGE_EMAIL','email');
    const {email}=parsed.data;
    if(await limited(request,reply,'appeal_request',email,5,3600))return;
    const eligible=await pool.query(`SELECT u.id FROM users u WHERE email=$1 AND email_verified_at IS NOT NULL
      AND (banned_at IS NOT NULL OR suspended_until>now())
      AND NOT EXISTS(SELECT 1 FROM moderation_appeals a WHERE a.user_id=u.id
        AND a.restriction=CASE WHEN u.banned_at IS NULL THEN 'suspension' ELSE 'ban' END
        AND a.restriction_until=coalesce(u.banned_at,u.suspended_until))`,[email]);
    if(eligible.rowCount){
      try{await sendChallenge(eligible.rows[0].id,email,'moderation_appeal');}
      catch(cause){if(cause instanceof EmailDeliveryError)return deliveryFailure(reply);throw cause;}
    }
    return {ok:true};
  });
  app.post('/api/auth/appeals',async(request,reply)=>{
    const parsed=z.object({email:z.string().trim().toLowerCase(),code:z.string().regex(/^\d{6}$/),statement:z.string().trim().min(20).max(2000)}).strict().safeParse(request.body);
    if(!parsed.success||!parseCollegeEmail(parsed.data.email))return error(reply,400,'INVALID_APPEAL');
    const {email,code,statement}=parsed.data;
    if(await limited(request,reply,'appeal_submit',email,12,900))return;
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const eligible=await client.query(`SELECT id FROM users WHERE email=$1 AND email_verified_at IS NOT NULL
        AND (banned_at IS NOT NULL OR suspended_until>now()) FOR UPDATE`,[email]);
      const user=eligible.rows[0];
      const outcome=user?await consumeChallenge(user.id,'moderation_appeal',code,client):'invalid';
      if(outcome!=='valid'){
        await client.query('COMMIT');
        return error(reply,400,outcome==='expired'?'CODE_EXPIRED':'INVALID_OR_EXPIRED_CODE');
      }
      const inserted=await client.query(`INSERT INTO moderation_appeals(user_id,restriction,restriction_until,statement)
        SELECT id,CASE WHEN banned_at IS NULL THEN 'suspension' ELSE 'ban' END, coalesce(banned_at,suspended_until),$2
        FROM users WHERE id=$1 AND (banned_at IS NOT NULL OR suspended_until>now())
        ON CONFLICT(user_id,restriction,restriction_until) DO NOTHING RETURNING id`,[user.id,statement]);
      await client.query('COMMIT');
      return inserted.rowCount?reply.code(201).send({id:inserted.rows[0].id}):error(reply,409,'APPEAL_UNAVAILABLE');
    }catch(cause){await client.query('ROLLBACK');throw cause;}
    finally{client.release();}
  });
  app.post("/api/auth/refresh", async (request, reply) => {
    const token = request.cookies.refresh;
    const [sid, secret] = token?.split(".") ?? [];
    if (!sid || !secret) return error(reply, 401, "INVALID_REFRESH");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query("SELECT s.*,u.id AS uid,u.banned_at,u.suspended_until FROM user_sessions s JOIN users u ON u.id=s.user_id WHERE s.id=$1 FOR UPDATE OF u", [sid]);
      const old = found.rows[0];
      if (!old || !await verifyCredentials(secret, old.refresh_token_hash)) { await client.query("ROLLBACK"); return error(reply, 401, "INVALID_REFRESH"); }
      if (old.revoked_at || old.banned_at || old.suspended_until&&new Date(old.suspended_until).getTime()>Date.now() || new Date(old.expires_at).getTime() <= Date.now()) { await client.query("UPDATE user_sessions SET revoked_at=now() WHERE family_id=$1", [old.family_id]); await client.query("COMMIT"); return error(reply, 401, "INVALID_REFRESH"); }
      await client.query("UPDATE user_sessions SET revoked_at=now() WHERE id=$1", [sid]);
      const account = await client.query(selectAccount, [old.uid]);
      const result = await issue(app, reply, account.rows[0], old.family_id, client);
      await client.query("COMMIT");
      return result;
    } catch (e) { await client.query("ROLLBACK"); throw e; }
    finally { client.release(); }
  });
  app.post("/api/auth/logout", async (request, reply) => {
    let claims: { id?: string; sub?: string; jti: string };
    try { claims = await request.jwtVerify<{ id?: string; sub?: string; jti: string }>(); }
    catch { return error(reply, 401, "UNAUTHORIZED"); }
    await pool.query("UPDATE user_sessions SET revoked_at=now() WHERE user_id=$1 AND family_id=(SELECT family_id FROM user_sessions WHERE id=$2)", [claims.id??claims.sub, claims.jti]);
    reply.clearCookie("refresh", cookie);
    return { ok: true };
  });
  app.patch("/api/auth/me", async (request, reply) => {
    const account = await session(app, request);
    if (!account) return error(reply, 401, "UNAUTHORIZED");
    const parsed = z.object({ name: nameRule, visibleName: visibleRule }).safeParse(request.body);
    if (!parsed.success) return error(reply, 400, "INVALID_FIELD", parsed.error.issues[0]?.path[0]?.toString() ?? "input");
    try {
      const result = await pool.query(`UPDATE users SET name=$2,visible_name=$3 WHERE id=$1 RETURNING id,username,name,visible_name AS "visibleName",avatar_url AS "avatarUrl",guild_primary_flair(id,flair) AS flair`, [account.id, parsed.data.name, parsed.data.visibleName]);
      return result.rows[0];
    } catch (cause) {
      if (isVisibleNameConflict(cause)) return reply.code(409).send({ error: { code: 'VISIBLE_NAME_TAKEN', message: 'Visible name is already in use.', field: 'visibleName' } });
      throw cause;
    }
  });
}
