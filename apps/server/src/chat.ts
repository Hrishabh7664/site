import { sql } from "drizzle-orm";
import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { db } from "./db/clients.js";
import { io } from "./services/roomService.js";
import {
  check,
  cursor,
  id,
  limit,
  media,
  name,
  one,
  page,
  paged,
  param,
  rows,
  seek,
  summary,
  windowSql,
  type Tx,
} from "./core.js";

export async function membership(cid: string, uid: string, tx: Tx = db) {
  const m = await one(
    sql`select m.role,c.type from conversation_members m join conversations c on c.id=m.conversation_id where c.id=${cid} and m.user_id=${uid} for share`,
    tx,
  );
  check(m);
  return m;
}
const message = z
  .object({
    content: z.string().trim().min(1).max(4000).optional(),
    mediaUrl: media.optional(),
  })
  .strict()
  .refine((b) => b.content || b.mediaUrl);
export async function send(cid: string, uid: string, body: unknown) {
  const b = message.parse(body);
  await limit("message:" + uid + cid, 45);
  const { item, members } = await db.transaction(async (tx) => {
    await membership(cid, uid, tx);
    const item = await one(
      sql`insert into messages(conversation_id,sender_id,content,media_url) values(${cid},${uid},${b.content ?? null},${b.mediaUrl ?? null}) returning *`,
      tx,
    );
    const members = await rows(
      sql`select user_id from conversation_members where conversation_id=${cid} for share`,
      tx,
    );
    return { item, members };
  });
  io?.to(members.map((m) => "user:" + m.user_id)).emit("message:new", item);
  return item;
}
const memberIds = z.array(id).min(1).max(49);
const add = (cid: string, ids: string[], tx: Tx) =>
  tx.execute(
    sql`insert into conversation_members(conversation_id,user_id) select ${cid},x from unnest(${sql.param(ids)}::uuid[]) x on conflict do nothing`,
  );
export function chat(app: FastifyInstance) {
  const base = "/api/conversations",
    path = base + "/:id";
  app.get(base, async (r) =>
    rows(sql`select c.*,last_msg.item last_message,
 (select count(*)::int from messages where conversation_id=c.id and sender_id!=m.user_id and created_at>coalesce(m.last_read_at,'-infinity')) unread_count,
 (select jsonb_agg(${summary}||jsonb_build_object('role',cm.role)) from conversation_members cm join users u on u.id=cm.user_id where cm.conversation_id=c.id) members
 from conversation_members m join conversations c on c.id=m.conversation_id left join lateral
 (select to_jsonb(t) item,t.created_at from messages t where t.conversation_id=c.id order by created_at desc limit 1) last_msg on true
 where m.user_id=${r.user.sub} order by coalesce(last_msg.created_at,c.created_at) desc ${windowSql(page.parse(r.query))}`),
  );
  app.post(base, async (r) => {
    const b = z
      .object({
        type: z.enum(["dm", "group"]),
        memberIds,
        name: name.optional(),
      })
      .strict()
      .parse(r.body);
    const uid = r.user.sub,
      ids = [...new Set([uid, ...b.memberIds])].sort(),
      dm = b.type === "dm";
    check(dm ? ids.length === 2 : ids.length >= 2, 400, "INVALID_MEMBERS");
    return db.transaction(async (tx) => {
      const c = await one(
        sql`insert into conversations(type,created_by,name,dm_key) values(${b.type},${uid},${dm ? null : (b.name ?? null)},${dm ? ids.join(":") : null}) on conflict(dm_key) do update set dm_key=excluded.dm_key returning id,name,type`,
        tx,
      );
      await add(c!.id, ids, tx);
      if (!dm)
        await tx.execute(
          sql`update conversation_members set role='admin' where conversation_id=${c!.id} and user_id=${uid}`,
        );
      return c;
    });
  });
  app.get(path + "/messages", async (r) => {
    const cid = param.parse(r.params).id,
      q = page.extend({ cursor }).parse(r.query);
    return db.transaction(async (tx) => {
      await membership(cid, r.user.sub, tx);
      return paged(
        await rows(
          sql`select t.*,to_char(t.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') cursor_time,0 sort_key from messages t where conversation_id=${cid} ${seek(q.cursor, sql`0::int`)} order by created_at desc,id desc limit ${q.limit + 1}`,
          tx,
        ),
        q.limit,
      );
    });
  });
  app.post(path + "/messages", (r) =>
    send(param.parse(r.params).id, r.user.sub, r.body),
  );
  app.post(path + "/read", async (r) => {
    check(
      await one(
        sql`update conversation_members set last_read_at=now() where conversation_id=${param.parse(r.params).id} and user_id=${r.user.sub} returning user_id`,
      ),
    );
    return { ok: true };
  });
  app.patch(path, async (r) => {
    const b = z
      .object({ name: name.optional(), avatarUrl: media.optional() })
      .strict()
      .parse(r.body);
    const c = await one(
      sql`update conversations c set name=coalesce(${b.name ?? null},name),avatar_url=coalesce(${b.avatarUrl ?? null},avatar_url) where id=${param.parse(r.params).id} and type='group' and exists(select from conversation_members where conversation_id=c.id and user_id=${r.user.sub} and role='admin') returning id,name,avatar_url`,
    );
    check(c);
    return c;
  });
  app.post(path + "/members", async (r) => {
    const cid = param.parse(r.params).id,
      b = z.object({ memberIds }).strict().parse(r.body);
    return db.transaction(async (tx) => {
      await tx.execute(
        sql`select id from conversations where id=${cid} for update`,
      );
      const m = await membership(cid, r.user.sub, tx);
      check(m.type === "group" && m.role === "admin");
      await add(cid, b.memberIds, tx);
      check(
        (await one(
          sql`select count(*) n from conversation_members where conversation_id=${cid}`,
          tx,
        ))!.n <= 50,
        400,
        "GROUP_FULL",
      );
      return { ok: true };
    });
  });
  app.delete(path + "/members/:userId", async (r) => {
    const { id: cid, userId } = param.extend({ userId: id }).parse(r.params);
    await db.transaction(async (tx) => {
      await tx.execute(
        sql`select id from conversations where id=${cid} for update`,
      );
      const m = await membership(cid, r.user.sub, tx);
      check(
        m.type === "group" && (m.role === "admin" || userId === r.user.sub),
      );
      await tx.execute(
        sql`delete from conversation_members where conversation_id=${cid} and user_id=${userId}`,
      );
      if (userId === r.user.sub && m.role === "admin")
        await tx.execute(
          sql`update conversation_members set role='admin' where conversation_id=${cid} and user_id=(select user_id from conversation_members where conversation_id=${cid} order by joined_at limit 1)`,
        );
    });
    io?.in("user:" + userId).socketsLeave("conversation:" + cid);
    return { ok: true };
  });
  app.get("/api/notifications", async (r) => {
    const q = page
      .extend({ cursor, unreadOnly: z.enum(["true", "false"]).optional() })
      .parse(r.query);
    return paged(
      await rows(
        sql`select t.*,to_char(t.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') cursor_time,0 sort_key from notifications t where user_id=${r.user.sub} and (${q.unreadOnly !== "true"} or read_at is null) ${seek(q.cursor, sql`0::int`)} order by created_at desc,id desc limit ${q.limit + 1}`,
      ),
      q.limit,
    );
  });
  app.patch("/api/notifications/:id/read", async (r) => {
    check(
      await one(
        sql`update notifications set read_at=now() where id=${param.parse(r.params).id} and user_id=${r.user.sub} returning id`,
      ),
    );
    return { ok: true };
  });
  app.post("/api/notifications/read-all", async (r) => {
    await db.execute(
      sql`update notifications set read_at=now() where user_id=${r.user.sub} and read_at is null`,
    );
    return { ok: true };
  });
}
