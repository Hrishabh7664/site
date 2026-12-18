import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { hash, verify, Algorithm } from "@node-rs/argon2";
import { randomBytes, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db, redis } from "./db/clients.js";
import { users, user_sessions } from "./db/schema.js";
import { parseCollegeEmail } from "./email.js";
import {
  avatar,
  check,
  id,
  key,
  limit,
  name,
  one,
  Problem,
  type Identity,
  type Tx,
} from "./core.js";
import { io } from "./services/roomService.js";

const digest = (value: string) =>
  hash(value, {
    algorithm: Algorithm.Argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
const dummy = await digest(randomUUID());
export async function verifyCredentials(password: string, stored?: string) {
  return (await verify(stored ?? dummy, password)) && Boolean(stored);
}
const password = z.string().min(8).max(256).regex(/[a-z]/i).regex(/[0-9]/);
const credentials = z
  .object({ email: z.string().max(128), password: z.string().max(256) })
  .strict();
const cookie = {
  path: "/api/auth",
  secure: true,
  httpOnly: true,
  sameSite: "strict" as const,
};
export function requireVerified(verified: boolean, passwordUser: boolean) {
  check(verified || passwordUser, 403, "VERIFICATION_REQUIRED");
}
export async function identity(app: FastifyInstance, token: string) {
  let claims: Identity;
  try {
    claims = app.jwt.verify<Identity>(token);
    id.parse(claims.sub);
    id.parse(claims.jti);
  } catch {
    throw new Problem(401, "UNAUTHORIZED");
  }
  const u =
    await one(sql`select s.family_id,u.id,u.username,u.display_name as "displayName",${avatar} as "avatarUrl",u.flair,u.role,u.division,u.branch_code,u.year_number,u.email_verified,u.password_hash is not null as password_user
 from users u join user_sessions s on s.user_id=u.id where u.id=${claims.sub} and s.id=${claims.jti} and s.revoked_at is null and s.expires_at>now()`);
  check(u, 401, "UNAUTHORIZED");
  requireVerified(u.email_verified, u.password_user);
  const {
    family_id,
    role,
    division,
    branch_code,
    year_number,
    email_verified,
    password_user,
    ...player
  } = u;
  return {
    family: family_id,
    user: { ...claims, role, branchCode: branch_code, yearNumber: year_number },
    division,
    player: player as FastifyRequest["player"],
  };
}
export function authRoutes(app: FastifyInstance) {
  async function issue(
    r: FastifyRequest,
    reply: FastifyReply,
    uid: string,
    tx: Tx,
    family = randomUUID(),
  ) {
    const u = await one(
      sql`select id,username,display_name as "displayName",${avatar} as "avatarUrl",flair,role,branch_code as "branchCode",year_number as "yearNumber",year_label as "yearLabel",branch_name as "branchName" from users u where id=${uid}`,
      tx,
    );
    check(u, 401, "UNAUTHORIZED");
    const jti = randomUUID(),
      secret = randomBytes(64).toString("base64url"),
      refreshToken = jti + "." + secret;
    await tx.execute(
      db
        .insert(user_sessions)
        .values({
          id: jti,
          user_id: uid,
          family_id: family,
          refresh_token_hash: await digest(secret),
          device: r.headers["user-agent"]?.slice(0, 100),
          user_agent: r.headers["user-agent"]?.slice(0, 512),
          ip: r.ip,
          expires_at: new Date(Date.now() + 604800000),
        })
        .getSQL(),
    );
    const { username, role, branchCode, yearNumber } = u;
    const accessToken = app.jwt.sign({
      sub: uid,
      username,
      role,
      branchCode,
      yearNumber,
      jti,
    });
    reply.header("Cache-Control", "no-store");
    if (r.headers.origin)
      reply.setCookie("refresh", refreshToken, { ...cookie, maxAge: 604800 });
    return {
      user: u,
      accessToken,
      token: accessToken,
      ...(!r.headers.origin ? { refreshToken } : {}),
    };
  }
  for (const action of ["register", "login"]) {
    app.post("/api/auth/" + action, async (r, reply) => {
      await limit(action + ":ip:" + r.ip, 5);
      const data = credentials
        .extend({
          displayName:
            action === "register" ? name.optional() : z.never().optional(),
        })
        .parse(r.body);
      const { email } = data,
        student = parseCollegeEmail(email),
        bucket = key(email);
      await limit(action + ":email:" + bucket, 10, 3600);
      if (action === "register") {
        check(student, 400, "INVALID_COLLEGE_EMAIL");
        const password_hash = await digest(password.parse(data.password));
        return db.transaction(async (tx) => {
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtext(${student.username}))`,
          );
          check(
            !(await one(sql`select 1 from users where email=${email}`, tx)),
            409,
            "ACCOUNT_CONFLICT",
          );
          const taken = new Set(
            (
              await tx.execute(
                sql`select username from users where username like ${student.username + "%"}`,
              )
            ).rows.map((x) => x.username),
          );
          let username = student.username;
          for (let i = 1; taken.has(username); i++)
            username = student.username + i;
          const [u] = await tx
            .insert(users)
            .values({
              email,
              username,
              password_hash,
              display_name: data.displayName ?? student.displayName,
              first_name: student.firstName,
              last_name: student.lastName,
              branch_code: student.branchCode,
              branch_name: student.branchName,
              admission_year: student.admissionYear,
              year_number: student.yearNumber,
              year_label: student.yearLabel,
              profile_picture_url:
                "https://api.dicebear.com/9.x/pixel-art/svg?seed=" + username,
            })
            .returning({ id: users.id });
          return issue(r, reply, u!.id, tx);
        });
      }
      const lock = "fail:" + bucket;
      check(Number(await redis.get(lock)) < 10, 429, "RATE_LIMITED");
      return db.transaction(async (tx) => {
        const u = await one(
          sql`select id,password_hash from users where email=${email} for update`,
          tx,
        );
        if (
          !(await verifyCredentials(data.password, u?.password_hash)) ||
          !student ||
          !u
        ) {
          await redis.eval(
            "local n=redis.call('incr',KEYS[1]); redis.call('expire',KEYS[1],n>=10 and 900 or 3600); return n",
            1,
            lock,
          );
          throw new Problem(401, "INVALID_CREDENTIALS", "Invalid credentials");
        }
        await redis.del(lock);
        await tx.execute(
          sql`update users set year_number=${student.yearNumber},year_label=${student.yearLabel} where id=${u.id}`,
        );
        return issue(r, reply, u.id, tx);
      });
    });
  }
  app.post("/api/auth/refresh", async (r, reply) => {
    await limit("refresh:" + r.ip, 60);
    const body = z
      .object({ refreshToken: z.string().optional() })
      .strict()
      .parse(r.body ?? {});
    const token = r.headers.origin
      ? r.cookies.refresh
      : (body.refreshToken ?? r.cookies.refresh);
    check(
      token && /^[\da-f-]{36}\.[\w-]{86}$/.test(token),
      401,
      "INVALID_REFRESH",
    );
    const [sid, secret] = token.split(".");
    const result = await db.transaction(async (tx) => {
      const s = await one(
        sql`select s.* from user_sessions s join users u on s.user_id=u.id where s.id=${id.parse(sid)} for update of u`,
        tx,
      );
      check(
        s && (await verify(s.refresh_token_hash, secret!)),
        401,
        "INVALID_REFRESH",
      );
      const active = await one(
        sql`select 1 from user_sessions where id=${sid} and revoked_at is null and expires_at>now() for update`,
        tx,
      );
      if (!active) {
        await tx.execute(
          sql`update user_sessions set revoked_at=now() where family_id=${s.family_id} and revoked_at is null`,
        );
        return { revoked: s.family_id };
      }
      await tx.execute(
        sql`update user_sessions set revoked_at=now() where id=${sid}`,
      );
      return issue(r, reply, s.user_id, tx, s.family_id);
    });
    if ("revoked" in result) {
      io?.in("family:" + result.revoked).disconnectSockets();
      throw new Problem(401, "INVALID_REFRESH");
    }
    io?.in("session:" + sid).disconnectSockets();
    return result;
  });
  app.post("/api/auth/logout", async (r, reply) => {
    await db.execute(
      sql`update user_sessions set revoked_at=now() where family_id=(select family_id from user_sessions where id=${r.user.jti}) and revoked_at is null`,
    );
    io?.in("session:" + r.user.jti).disconnectSockets();
    reply.clearCookie("refresh", cookie);
    return { ok: true };
  });
  app.post("/api/auth/change-password", async (r, reply) => {
    await limit("password:" + r.user.sub, 5);
    const data = z
      .object({ currentPassword: z.string().max(256), newPassword: password })
      .strict()
      .parse(r.body);
    await db.transaction(async (tx) => {
      const u = await one(
        sql`select password_hash from users where id=${r.user.sub} for update`,
        tx,
      );
      check(
        await verifyCredentials(data.currentPassword, u?.password_hash),
        401,
        "INVALID_CREDENTIALS",
      );
      await tx.execute(
        sql`update users set password_hash=${await digest(data.newPassword)},updated_at=now() where id=${r.user.sub}`,
      );
      await tx.execute(
        sql`update user_sessions set revoked_at=now() where user_id=${r.user.sub} and revoked_at is null`,
      );
    });
    io?.in("user:" + r.user.sub).disconnectSockets();
    reply.clearCookie("refresh", cookie);
    return { ok: true };
  });
}
