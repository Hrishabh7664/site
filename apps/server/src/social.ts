import { sql, type SQL } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { db, redis } from "./db/clients.js";
import {
  check,
  background,
  cache,
  id,
  limit,
  media,
  name,
  notify,
  one,
  page,
  paged,
  paging,
  param,
  privileged,
  role,
  rows,
  seek,
  summary,
  username,
  windowSql,
  cursor,
  type Tx,
} from "./core.js";

const tables = {
  post: "posts",
  comment: "comments",
  confession: "confessions",
  college_corner: "college_corner_questions",
};
const types = z.enum(["post", "comment", "confession", "college_corner"]);
type Kind = z.infer<typeof types>;
const route = {
  post: "posts",
  comment: "comments",
  confession: "confessions",
  college_corner: "college-corner",
};
const category = z.enum([
  "general",
  "academic",
  "branch",
  "year",
  "division",
  "question",
]);
const confession = z.enum([
  "general",
  "funny",
  "wholesome",
  "crush",
  "rant",
  "advice",
]);
const scope = z.enum(["college", "branch", "year", "division"]);
const status = z.enum([
  "open",
  "under_review",
  "response_received",
  "resolved",
]);
const content = z.string().trim().min(1).max(5000),
  title = content.max(200);
const anonymous = z.boolean().default(false);
const poll = z
  .object({
    question: title,
    options: z
      .array(z.object({ id: name, text: title }).strict())
      .min(2)
      .max(10)
      .refine((a) => new Set(a.map((o) => o.id)).size === a.length),
    expiresAt: z.iso.datetime(),
  })
  .strict();
const refs = (r: FastifyRequest) => ({
  college: null,
  branch: r.user.branchCode.toLowerCase(),
  year: String(r.user.yearNumber),
  division: r.division
    ? r.user.branchCode.toLowerCase() +
      "-" +
      r.user.yearNumber +
      "-" +
      r.division
    : null,
});
function visible(r: FastifyRequest) {
  const a = refs(r);
  return sql`(scope='college' or (scope='branch' and scope_ref=${a.branch}) or (scope='year' and scope_ref=${a.year}) or (scope='division' and scope_ref=${a.division}))`;
}
function active(k: Kind, r: FastifyRequest) {
  if (k === "college_corner") return sql`not t.hidden`;
  if (k === "post") return sql`t.status='active' and ${visible(r)}`;
  if (k === "comment")
    return sql`t.status='active' and exists(select 1 from posts p where p.id=t.post_id and p.status='active' and ${visible(r)})`;
  return sql`t.status='active'`;
}
const projection = (k: Kind) =>
  sql`(to_jsonb(t)-'author_id') || jsonb_build_object('author',${k === "confession" ? sql`null::jsonb` : sql`case when not t.is_anonymous then ${summary} end`}) as item`;
async function read(k: Kind, r: FastifyRequest, target: string) {
  const row = await one(
    sql`select ${projection(k)} from ${sql.identifier(tables[k])} t join users u on u.id=t.author_id where t.id=${target} and ${active(k, r)}`,
  );
  check(row, 404, "NOT_FOUND");
  return row.item;
}
export async function feed(
  r: FastifyRequest,
  k: Kind,
  extra: SQL = sql`true`,
  top = false,
  profile = false,
) {
  const q = z
    .object({
      limit: paging.limit,
      cursor,
      sort: z.enum(["new", "top", "trending", "category"]).default("new"),
      category: (k === "confession" ? confession : category).optional(),
      scope: scope.optional(),
      scopeRef: name.optional(),
      status: status.optional(),
      asOf: z.iso.datetime().optional(),
    })
    .strict()
    .parse(profile ? {} : r.query);
  const asOf = q.asOf ?? new Date(Date.now() + 1).toISOString();
  const sort =
    top || q.sort === "top"
      ? sql`t.score`
      : q.sort === "trending"
        ? sql`t.score/power(greatest(0,extract(epoch from (${asOf}::timestamptz-t.created_at))/3600)::float8+2,1.5)`
        : q.sort === "category" && k === "confession"
          ? sql`array_position(array['rant','wholesome','general','funny','crush','advice'],t.category)`
          : sql`0::int`;
  const filters = [active(k, r), extra];
  if (q.category && (k === "post" || k === "confession"))
    filters.push(sql`t.category=${q.category}`);
  if (q.scope && k === "post") filters.push(sql`t.scope=${q.scope}`);
  if (q.scopeRef && k === "post") filters.push(sql`t.scope_ref=${q.scopeRef}`);
  if (q.status && k === "college_corner")
    filters.push(sql`t.status=${q.status}`);
  const data =
    await rows(sql`select ${projection(k)},t.id,t.created_at,to_char(t.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') cursor_time,${sort} sort_key from ${sql.identifier(tables[k])} t join users u on u.id=t.author_id
 where ${sql.join(filters, sql` and `)} and t.created_at<=${asOf}::timestamptz ${seek(q.cursor, sort)}
 order by sort_key desc,t.created_at desc,t.id desc limit ${q.limit + 1}`);
  const result = paged(data, q.limit);
  return { ...result, items: result.items.map((x) => x.item), asOf };
}
async function points(tx: Tx, uid: string, n: number) {
  await tx.execute(
    sql`insert into community_events(user_id,points) values(${uid},${n})`,
  );
  await tx.execute(
    sql`update users set community_score=community_score+${n} where id=${uid}`,
  );
}
async function vote(r: FastifyRequest, k: Kind) {
  const { id: target } = param.parse(r.params),
    { value } = z
      .object({ value: z.union([z.literal(1), z.literal(-1)]) })
      .strict()
      .parse(r.body);
  const uid = r.user.sub,
    table = sql.identifier(tables[k]);
  await limit("vote:" + uid, 60);
  const { updated, owner } = await db.transaction(async (tx) => {
    const row = await one(
      sql`select author_id,${k === "confession" ? sql`true` : sql`is_anonymous`} private from ${table} t where id=${target} and ${active(k, r)} for update`,
      tx,
    );
    check(row, 404, "NOT_FOUND");
    check(row.author_id !== uid, 403, "SELF_VOTE_FORBIDDEN");
    const where = sql`user_id=${uid} and target_type=${k} and target_id=${target}`;
    const old =
      (await one(sql`select value from votes where ${where}`, tx))?.value ?? 0;
    const next = old === value ? 0 : value;
    if (!next) await tx.execute(sql`delete from votes where ${where}`);
    else
      await tx.execute(
        sql`insert into votes(user_id,target_type,target_id,value) values(${uid},${k},${target},${value}) on conflict(user_id,target_type,target_id) do update set value=excluded.value,updated_at=now()`,
      );
    const delta = next - old;
    const updated = await one(
      sql`update ${table} set upvotes=upvotes+${Number(next === 1) - Number(old === 1)},downvotes=downvotes+${Number(next === -1) - Number(old === -1)},score=score+${delta}
   ${k === "confession" ? sql`,status=case when score+${delta}<=-5 then 'hidden' else status end` : sql``} where id=${target} returning score,upvotes,downvotes`,
      tx,
    );
    if (!row.private) await points(tx, row.author_id, delta);
    return { updated, owner: row.author_id };
  });
  if (k === "confession") await redis.del(today());
  if (updated && value === 1 && [1, 5, 10, 50, 100].includes(updated.score))
    background(() =>
      notify(owner, "vote", {
        targetType: k,
        targetId: target,
        score: updated.score,
      }),
    );
  return updated;
}
const today = () =>
  "top:" + new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const hide = (k: Kind) =>
  sql`update ${sql.identifier(tables[k])} set ${k === "college_corner" ? sql`hidden=true` : sql`status='hidden'`} where id=`;
export function social(app: FastifyInstance) {
  for (const k of types.options) {
    const path = "/api/" + route[k];
    app.post(path + "/:id/vote", (r) => vote(r, k));
    if (k !== "comment") app.get(path, (r) => feed(r, k));
    if (k !== "college_corner")
      app.delete(path + "/:id", async (r) => {
        const target = param.parse(r.params).id;
        if (k === "confession") role(r, "admin", "moderator");
        await db.transaction(async (tx) => {
          const row = await one(
            sql`update ${sql.identifier(tables[k])} set status='removed' where id=${target} and status!='removed' and (author_id=${r.user.sub} or ${privileged(r)}) returning id${k === "comment" ? sql`,post_id` : sql``}`,
            tx,
          );
          check(row);
          if (row.post_id)
            await tx.execute(
              sql`update posts set comment_count=greatest(0,comment_count-1) where id=${row.post_id}`,
            );
        });
        if (k === "confession") await redis.del(today());
        return { ok: true };
      });
    app.get("/api/moderation/" + route[k] + "/:id/author", async (r) => {
      role(r, "moderator", "admin");
      const target = param.parse(r.params).id;
      const row = await one(
        sql`select author_id from ${sql.identifier(tables[k])} where id=${target}`,
      );
      check(row, 404, "NOT_FOUND");
      await db.execute(
        sql`insert into moderation_audit(actor_id,target_id,action) values(${r.user.sub},${target},'reveal')`,
      );
      return row;
    });
  }
  app.post("/api/posts", async (r) => {
    const b = z
      .object({
        content,
        title: title.optional(),
        category,
        scope: scope.default("college"),
        scopeRef: name.optional(),
        isAnonymous: anonymous,
        mediaUrls: z.array(media).max(8).default([]),
        poll: poll.optional(),
      })
      .strict()
      .parse(r.body);
    const ref = refs(r)[b.scope];
    check(
      (b.scope === "college" || ref) && (!b.scopeRef || ref === b.scopeRef),
    );
    const p = await one(
      sql`insert into posts(author_id,content,title,category,scope,scope_ref,is_anonymous,media_urls,poll) values(${r.user.sub},${b.content},${b.title ?? null},${b.category},${b.scope},${ref},${b.isAnonymous},${sql.param(b.mediaUrls)}::text[],${JSON.stringify(b.poll) ?? null}::jsonb) returning id`,
    );
    return read("post", r, p!.id);
  });
  app.get("/api/posts/:id", (r) => read("post", r, param.parse(r.params).id));
  app.get("/api/users/:username/posts", (r) =>
    feed(
      r,
      "post",
      sql`u.username=${username.parse(r.params).username} and not t.is_anonymous and coalesce((privacy->>'showPosts')::boolean,true)`,
    ),
  );
  app.get("/api/posts/:id/comments", async (r) => {
    const p = param.parse(r.params).id;
    await read("post", r, p);
    return feed(r, "comment", sql`t.post_id=${p}`);
  });
  app.post("/api/posts/:id/comments", async (r) => {
    const p = param.parse(r.params).id,
      b = z
        .object({ content, parentId: id.optional(), isAnonymous: anonymous })
        .strict()
        .parse(r.body);
    const result = await db.transaction(async (tx) => {
      const post = await one(
        sql`update posts t set comment_count=comment_count+1 where id=${p} and ${active("post", r)} returning author_id`,
        tx,
      );
      check(post, 404, "NOT_FOUND");
      if (b.parentId)
        check(
          await one(
            sql`select 1 from comments where id=${b.parentId} and post_id=${p} and status='active'`,
            tx,
          ),
          400,
          "INVALID_PARENT",
        );
      const c = await one(
        sql`insert into comments(post_id,author_id,content,parent_id,is_anonymous) values(${p},${r.user.sub},${b.content},${b.parentId ?? null},${b.isAnonymous}) returning id`,
        tx,
      );
      return { owner: post.author_id, id: c!.id };
    });
    if (result.owner !== r.user.sub)
      background(() =>
        notify(result.owner, "comment", { postId: p, commentId: result.id }),
      );
    return read("comment", r, result.id);
  });
  app.post("/api/confessions", async (r) => {
    const b = z
      .object({ content, category: confession.default("general") })
      .strict()
      .parse(r.body);
    const row = await one(
      sql`insert into confessions(author_id,content,category) values(${r.user.sub},${b.content},${b.category}) returning id`,
    );
    await redis.del(today());
    return read("confession", r, row!.id);
  });
  app.get("/api/confessions/top-today", async () =>
    cache(today(), 60, async () => ({
      confession:
        (await one(
          sql`select id,content,category,score,upvotes,created_at from confessions where status='active' and created_at>=date_trunc('day',now(),'Asia/Kolkata') order by score desc,created_at desc limit 1`,
        )) ?? null,
    })),
  );

  const corner = "/api/college-corner";
  app.post(corner, async (r) => {
    const b = z
      .object({ title, body: content, isAnonymous: anonymous })
      .strict()
      .parse(r.body);
    const row = await one(
      sql`insert into college_corner_questions(author_id,title,body,is_anonymous) values(${r.user.sub},${b.title},${b.body},${b.isAnonymous}) returning id`,
    );
    return read("college_corner", r, row!.id);
  });
  app.get(corner + "/leaderboard", (r) =>
    feed(r, "college_corner", undefined, true),
  );
  app.get(corner + "/:id", async (r) => {
    const target = param.parse(r.params).id,
      q = await read("college_corner", r, target);
    return {
      ...q,
      responses: await rows(
        sql`select t.id,t.content,t.created_at,t.is_official,${summary} author from college_corner_responses t join users u on u.id=t.responder_id where question_id=${target} order by t.created_at ${windowSql(page.parse(r.query))}`,
      ),
    };
  });
  app.post(corner + "/:id/respond", async (r) => {
    role(r, "official", "admin");
    const target = param.parse(r.params).id,
      b = z.object({ content }).strict().parse(r.body);
    return db.transaction(async (tx) => {
      const q = await one(
        sql`update college_corner_questions set status=case when status='resolved' then status else 'response_received' end where id=${target} and not hidden returning id`,
        tx,
      );
      check(q, 404, "NOT_FOUND");
      await points(tx, r.user.sub, 1);
      return one(
        sql`insert into college_corner_responses(question_id,responder_id,content,is_official) values(${target},${r.user.sub},${b.content},true) returning id,content,is_official,created_at`,
        tx,
      );
    });
  });
  app.patch(corner + "/:id/status", async (r) => {
    const b = z.object({ status }).strict().parse(r.body);
    const q = await one(
      sql`update college_corner_questions set status=${b.status} where id=${param.parse(r.params).id} and not hidden and (author_id=${r.user.sub} or ${["admin", "official"].includes(r.user.role)}) returning id,status`,
    );
    check(q);
    return q;
  });
  app.post("/api/reports", async (r) => {
    const b = z
      .object({
        targetType: types,
        targetId: id,
        reason: title,
        details: content.optional(),
      })
      .strict()
      .parse(r.body);
    const k = b.targetType;
    const hidden = await db.transaction(async (tx) => {
      check(
        await one(
          sql`select id from ${sql.identifier(tables[k])} t where id=${b.targetId} and ${active(k, r)} for update`,
          tx,
        ),
        404,
        "NOT_FOUND",
      );
      await tx.execute(
        sql`insert into reports(reporter_id,target_type,target_id,reason,details) values(${r.user.sub},${k},${b.targetId},${b.reason},${b.details ?? null})`,
      );
      const count = await one(
        sql`select count(*) n from reports where target_id=${b.targetId} and target_type=${k} and status='open'`,
        tx,
      );
      if (count!.n < 5) return false;
      await tx.execute(sql`${hide(k)}${b.targetId}`);
      return true;
    });
    if (hidden) {
      if (k === "confession") await redis.del(today());
      background(async () => {
        const mods = await rows(
          sql`select id from users where role in ('admin','moderator')`,
        );
        await Promise.all(
          mods.map((m) =>
            notify(m.id, "system", { targetId: b.targetId, targetType: k }),
          ),
        );
      });
    }
    return { ok: true };
  });
  const reports = "/api/moderation/reports",
    review = z.enum(["open", "reviewed", "actioned", "dismissed"]);
  app.get(reports, async (r) => {
    role(r, "admin", "moderator");
    const q = page.extend({ status: review.default("open") }).parse(r.query);
    return rows(
      sql`select * from reports where status=${q.status} order by created_at ${windowSql(q)}`,
    );
  });
  app.patch(reports + "/:id", async (r) => {
    role(r, "admin", "moderator");
    const b = z
      .object({ status: review, action: title.optional() })
      .strict()
      .parse(r.body);
    const result = await one(
      sql`update reports set status=${b.status},action=${b.action ?? null} where id=${param.parse(r.params).id} returning id,status`,
    );
    check(result, 404, "NOT_FOUND");
    return result;
  });
  for (const action of ["hide", "remove"])
    app.post("/api/moderation/posts/:id/" + action, async (r) => {
      role(r, "admin", "moderator");
      const target = param.parse(r.params).id;
      return db.transaction(async (tx) => {
        const p = await one(
          sql`update posts set status=${action === "hide" ? "hidden" : "removed"} where id=${target} returning id,status`,
          tx,
        );
        check(p, 404, "NOT_FOUND");
        await tx.execute(
          sql`insert into moderation_audit(actor_id,target_id,action) values(${r.user.sub},${target},${action})`,
        );
        return p;
      });
    });
}
