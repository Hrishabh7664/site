import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { sql, eq } from "drizzle-orm";
import { db, redis } from "./db/clients.js";
import { users } from "./db/schema.js";
import { feed } from "./social.js";
import {
  background,
  check,
  id,
  limit,
  media,
  name,
  notify,
  one,
  page,
  param,
  rows,
  summary,
  username,
  windowSql,
  type Tx,
} from "./core.js";

const profile = z
  .object({
    displayName: name,
    bio: z.string().max(500),
    avatarUrl: media,
    profilePictureUrl: media,
    gamingAvatarUrl: media,
    useGamingAvatar: z.boolean(),
    privacy: z
      .object({
        showEmail: z.boolean(),
        showBranch: z.boolean(),
        showYear: z.boolean(),
        showFriends: z.boolean(),
        showPosts: z.boolean(),
      })
      .partial()
      .strict(),
    interestTags: z.array(name).max(20),
  })
  .partial()
  .strict();
async function patch(r: FastifyRequest) {
  const b = profile.parse(r.body),
    uid = r.user.sub;
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({
        display_name: b.displayName,
        bio: b.bio,
        profile_picture_url: b.profilePictureUrl ?? b.avatarUrl,
        gaming_avatar_url: b.gamingAvatarUrl,
        use_gaming_avatar: b.useGamingAvatar,
        privacy: sql`privacy || ${JSON.stringify(b.privacy ?? {})}::jsonb`,
        updated_at: new Date(),
      })
      .where(eq(users.id, uid));
    if (b.interestTags) {
      await tx.execute(sql`delete from user_interests where user_id=${uid}`);
      await tx.execute(
        sql`insert into user_interests(user_id,tag_id) select ${uid},x from unnest(${sql.param(b.interestTags)}::text[]) x on conflict do nothing`,
      );
    }
  });
  await redis.incr("boards:version");
  return own(r);
}
const own = (r: FastifyRequest) =>
  one(
    sql`select u.id,u.email,u.username,u.role,u.display_name "displayName",first_name "firstName",last_name "lastName",branch_code "branchCode",branch_name "branchName",admission_year "admissionYear",year_number "yearNumber",year_label "yearLabel",email_verified "emailVerified",bio,profile_picture_url "profilePictureUrl",gaming_avatar_url "gamingAvatarUrl",use_gaming_avatar "useGamingAvatar",privacy,flair,(${summary})->>'avatarUrl' "avatarUrl",array(select tag_id from user_interests where user_id=u.id) "interestTags" from users u where id=${r.user.sub}`,
  );
async function stats(uid: string) {
  return one(sql`select coalesce((select avg(gpa) from academic_records where user_id=u.id and verified),u.academic_score) academic_score,u.community_score,u.gaming_score,coalesce(l.wins,0) wins,l.rank,
 array(select badge_id from user_badges where user_id=u.id and (expires_at is null or expires_at>now())
 union select 'campus_elite' where u.id in (select user_id from academic_records where verified group by user_id order by avg(gpa) desc,user_id limit 50)) badges
 from users u left join (select user_id,wins,row_number() over(order by points desc,highest_score desc,user_id) rank from leaderboard_entries where game_id='overall' and scope='all') l on l.user_id=u.id where u.id=${uid}`);
}
async function friends(uid: string, q: z.infer<typeof page>, online = false) {
  const ids = online ? await redis.smembers("presence:users") : [];
  return rows(
    sql`select (${summary})->>'id' id,u.username,u.display_name "displayName",(${summary})->>'avatarUrl' "avatarUrl",u.flair from friendships f join users u on u.id=f.friend_id where f.user_id=${uid} ${online ? sql`and u.id=any(${sql.param(ids)}::uuid[])` : sql``} order by u.username ${windowSql(q)}`,
  );
}
async function accept(tx: Tx, request: string, uid: string) {
  const row = await one(
    sql`update friend_requests set status='accepted',responded_at=now() where id=${request} and status='pending' and to_user_id=${uid} returning *`,
    tx,
  );
  check(row);
  await tx.execute(
    sql`insert into friendships(user_id,friend_id) values(${uid},${row.from_user_id}),(${row.from_user_id},${uid}) on conflict do nothing`,
  );
  return row;
}
export function people(app: FastifyInstance) {
  app.get("/api/auth/me", own);
  app.patch("/api/auth/me", patch);
  app.patch("/api/profile/me", patch);
  app.get("/api/profile/me", async (r) => {
    const s = await stats(r.user.sub);
    return { user: await own(r), stats: s, badges: s?.badges };
  });
  const lookup = async (r: FastifyRequest) => {
    const row = await one(
      sql`select u.id,${summary} person,bio,privacy,case when (privacy->>'showEmail')::boolean then email end email,array(select tag_id from user_interests where user_id=u.id) interests from users u where username=${username.parse(r.params).username} and year_number>0`,
    );
    check(row, 404, "NOT_FOUND");
    return row;
  };
  app.get("/api/profile/:username", async (r) => {
    const u = await lookup(r),
      s = await stats(u.id);
    return {
      user: {
        ...u.person,
        bio: u.bio,
        interestTags: u.interests,
        email: u.email ?? undefined,
      },
      stats: s,
      badges: s?.badges,
      friends:
        u.privacy.showFriends === false
          ? undefined
          : await friends(u.id, { limit: 10, offset: 0 }),
      posts:
        u.privacy.showPosts === false
          ? []
          : (
              await feed(
                r,
                "post",
                sql`u.id=${u.id} and not t.is_anonymous and t.scope='college'`,
                false,
                true,
              )
            ).items,
    };
  });
  app.get("/api/profile/:username/friends", async (r) => {
    const u = await lookup(r);
    check(u.privacy.showFriends !== false || u.id === r.user.sub);
    return friends(u.id, page.parse(r.query));
  });
  app.get("/api/profile/:username/badges", async (r) =>
    rows(
      sql`select b.*,awarded_at from badges b join user_badges ub on b.id=ub.badge_id where user_id=${(await lookup(r)).id} and (expires_at is null or expires_at>now()) order by awarded_at desc ${windowSql(page.parse(r.query))}`,
    ),
  );
  app.get("/api/users/:username/stats", async (r) =>
    stats((await lookup(r)).id),
  );
  app.get("/api/users/search", async (r) => {
    await limit("search:" + r.user.sub, 60);
    const q = page
        .extend({
          q: z
            .string()
            .trim()
            .min(2)
            .max(64)
            .regex(/^[\p{L}\d .-]+$/u),
        })
        .parse(r.query),
      prefix = q.q.toLowerCase() + "%";
    return (
      await rows(
        sql`select ${summary} person from users u where year_number>0 and id!=${r.user.sub} and (username like ${prefix} or lower(display_name) like ${prefix}) and not exists(select 1 from friendships where user_id=${r.user.sub} and friend_id=u.id) order by username limit ${Math.min(20, q.limit)} offset ${q.offset}`,
      )
    ).map((x) => x.person);
  });
  const base = "/api/friends",
    path = base + "/requests";
  app.get(base, (r) => friends(r.user.sub, page.parse(r.query)));
  app.get(base + "/online", (r) =>
    friends(r.user.sub, page.parse(r.query), true),
  );
  app.get(path, (r) =>
    rows(
      sql`select * from friend_requests where status='pending' and (from_user_id=${r.user.sub} or to_user_id=${r.user.sub}) order by created_at desc ${windowSql(page.parse(r.query))}`,
    ),
  );
  app.post(path, async (r) => {
    const uid = r.user.sub,
      other = z.object({ userId: id }).strict().parse(r.body).userId;
    check(other !== uid, 400, "SELF_REQUEST");
    await limit("friend:" + uid, 20);
    const result = await db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${[uid, other].sort().join(":")}))`,
      );
      check(
        !(await one(
          sql`select 1 from friendships where user_id=${uid} and friend_id=${other}`,
          tx,
        )),
        409,
        "ALREADY_FRIENDS",
      );
      const reverse = await one(
        sql`select id from friend_requests where from_user_id=${other} and to_user_id=${uid} and status='pending'`,
        tx,
      );
      if (reverse) return accept(tx, reverse.id, uid);
      return one(
        sql`insert into friend_requests(from_user_id,to_user_id) values(${uid},${other}) returning *`,
        tx,
      );
    });
    background(() =>
      notify(other, "friend_request", {
        actorId: uid,
        status: result!.status,
        requestId: result!.id,
      }),
    );
    return result;
  });
  app.post(path + "/:id/accept", async (r) => {
    const result = await db.transaction((tx) =>
      accept(tx, param.parse(r.params).id, r.user.sub),
    );
    background(() =>
      notify(result.from_user_id, "friend_request", {
        actorId: r.user.sub,
        status: "accepted",
      }),
    );
    return result;
  });
  for (const action of ["decline", "cancel"])
    app.post(path + "/:id/" + action, async (r) => {
      const row = await one(
        sql`update friend_requests set status=${action === "cancel" ? "cancelled" : "declined"},responded_at=now() where id=${param.parse(r.params).id} and status='pending' and ${sql.identifier(action === "cancel" ? "from_user_id" : "to_user_id")}=${r.user.sub} returning *`,
      );
      check(row);
      return row;
    });
  app.delete(base + "/:userId", async (r) => {
    const other = z.object({ userId: id }).strict().parse(r.params).userId,
      uid = r.user.sub;
    await db.execute(
      sql`delete from friendships where (user_id=${uid} and friend_id=${other}) or (user_id=${other} and friend_id=${uid})`,
    );
    return { ok: true };
  });
}
