import { sql } from "drizzle-orm";
import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { db, redis } from "./db/clients.js";
import {
  background,
  cache,
  check,
  id,
  key,
  name,
  notify,
  one,
  page,
  rows,
  summary,
  windowSql,
} from "./core.js";
import type { Handoff } from "./services/roomService.js";

const result = z
  .object({
    sessionId: id,
    gameId: name,
    winnerId: id,
    players: z
      .array(
        z
          .object({
            userId: id,
            score: z.number().int().min(0).max(10000000),
            rank: z.number().int().min(1).max(8),
            stats: z
              .record(z.string(), z.unknown())
              .default({})
              .refine((s) => JSON.stringify(s).length <= 4096),
          })
          .strict(),
      )
      .min(1)
      .max(8),
  })
  .strict();
const awards = [100, 60, 40];
const period = z.enum(["all", "weekly", "monthly"]).default("all");
const since = sql`case scope when 'weekly' then date_trunc('week',now(),'Asia/Kolkata') when 'monthly' then date_trunc('month',now(),'Asia/Kolkata') else '-infinity'::timestamptz end`;
async function award(ids: string[]) {
  const earned = await rows(sql`insert into user_badges(user_id,badge_id)
 select user_id,badge from leaderboard_entries cross join (values ('first_blood',1),('gaming_champion',5)) rules(badge,threshold)
 where game_id='overall' and scope='all' and wins>=threshold and user_id=any(${sql.param(ids)}::uuid[])
 on conflict do nothing returning user_id,badge_id`);
  await Promise.all(
    earned.map((b) => notify(b.user_id, "badge", { badgeId: b.badge_id })),
  );
}
export function scores(app: FastifyInstance) {
  app.post("/api/session/result", async (r) => {
    const b = result.parse(r.body),
      uid = r.user.sub;
    const data = await db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${b.sessionId}))`,
      );
      const old = await one(
        sql`select host_id,game_id from matches where id=${b.sessionId}`,
        tx,
      );
      if (old) {
        check(old.host_id === uid && old.game_id === b.gameId);
        return rows(
          sql`select user_id "userId",score,rank,stats from match_players where match_id=${b.sessionId} order by rank`,
          tx,
        );
      }
      const saved = await redis.get("handoff:" + b.sessionId);
      check(saved, 404, "SESSION_EXPIRED");
      const h = JSON.parse(saved) as Handoff & { started: number };
      check(h.hostId === uid && h.gameId === b.gameId);
      const ids = new Set(b.players.map((p) => p.userId));
      check(
        ids.size === b.players.length &&
          h.players.length === ids.size &&
          h.players.every((p) => ids.has(p.id)),
      );
      check(
        new Set(b.players.map((p) => p.rank)).size === ids.size &&
          b.players.every((p) => p.rank <= ids.size) &&
          b.players.find((p) => p.rank === 1)?.userId === b.winnerId,
        400,
        "INVALID_RANKS",
      );
      await tx.execute(
        sql`insert into matches(id,game_id,room_code,host_id,winner_id,started_at,ended_at) values(${b.sessionId},${b.gameId},${h.roomCode},${uid},${b.winnerId},${new Date(h.started).toISOString()},now())`,
      );
      const values = sql.join(
        b.players.map(
          (p) =>
            sql`(${b.sessionId}::uuid,${p.userId}::uuid,${p.score}::int,${p.rank}::int,${JSON.stringify(p.stats)}::jsonb)`,
        ),
        sql`,`,
      );
      await tx.execute(
        sql`insert into match_players(match_id,user_id,score,rank,stats) values ${values}`,
      );
      const players = sql`select user_id,score,(rank=1)::int won,case rank when 1 then ${awards[0]}::int when 2 then ${awards[1]}::int when 3 then ${awards[2]}::int else 10 end pts from match_players where match_id=${b.sessionId}`;
      const prev = (column: string) =>
        sql`case when l.updated_at>=case l.scope when 'weekly' then date_trunc('week',now(),'Asia/Kolkata') when 'monthly' then date_trunc('month',now(),'Asia/Kolkata') else '-infinity'::timestamptz end then l.${sql.identifier(column)} else 0 end`;
      await tx.execute(sql`insert into leaderboard_entries as l(user_id,game_id,scope,wins,losses,matches_played,highest_score,points)
    select user_id,g,s,won,1-won,1,score,pts from (${players}) p cross join unnest(array[${b.gameId},'overall']) g cross join unnest(array['all','weekly','monthly']) s order by user_id,g,s
    on conflict(user_id,game_id,scope) do update set wins=${prev("wins")}+excluded.wins,losses=${prev("losses")}+excluded.losses,matches_played=${prev("matches_played")}+1,
    highest_score=greatest(${prev("highest_score")},excluded.highest_score),points=${prev("points")}+excluded.points,updated_at=now()`);
      await tx.execute(
        sql`update users u set gaming_score=gaming_score+p.pts from (${players}) p where u.id=p.user_id`,
      );
      return b.players.sort((a, b) => a.rank - b.rank);
    });
    background(() => award(data.map((p) => p.userId)));
    await redis.incr("boards:version");
    return { ok: true, results: data };
  });
  for (const board of ["gaming", "gaming/overall", "community", "academic"])
    app.get("/api/leaderboards/" + board, async (r) => {
      const academic = board === "academic";
      const q = page
        .extend({
          scope: academic
            ? z.enum(["college", "branch", "year"]).default("college")
            : period,
          gameId: name.default("overall"),
          ref: name.optional(),
        })
        .parse(r.query);
      const version = await redis.get("boards:version");
      return cache(
        "board:" +
          version +
          ":" +
          key(
            board +
              JSON.stringify(q) +
              (academic && !q.ref ? r.user.branchCode + r.user.yearNumber : ""),
          ),
        30,
        async () => {
          let source = sql`select user_id,points,wins,losses,matches_played,highest_score from leaderboard_entries where game_id=${board === "gaming" ? q.gameId : "overall"} and scope=${q.scope} and updated_at>=${since}`;
          if (board === "community")
            source =
              q.scope === "all"
                ? sql`select id user_id,community_score points from users where year_number>0`
                : sql`select user_id,sum(points) points from community_events where created_at>=date_trunc(${q.scope === "weekly" ? "week" : "month"},now(),'Asia/Kolkata') group by user_id`;
          if (academic)
            source = sql`select user_id,avg(gpa) points,row_number() over(order by avg(gpa) desc,user_id)<=50 elite from academic_records where verified group by user_id`;
          const filter =
            q.scope === "branch"
              ? sql`u.branch_code=${q.ref?.toUpperCase() ?? r.user.branchCode} and coalesce((privacy->>'showBranch')::boolean,true)`
              : q.scope === "year"
                ? sql`u.year_number::text=${q.ref ?? String(r.user.yearNumber)} and coalesce((privacy->>'showYear')::boolean,true)`
                : sql`true`;
          return rows(sql`with ranked as (select p.*,row_number() over(order by points desc,${board.startsWith("gaming") ? sql`highest_score desc,` : sql``}user_id)::int rank from (${source}) p join users u on u.id=p.user_id where ${filter} order by rank ${windowSql(q)})
   select a.*,${summary} author,array(select badge_id from user_badges where user_id=a.user_id and (expires_at is null or expires_at>now())) ${academic ? sql`|| case when a.elite then array['campus_elite'] else array[]::text[] end` : sql``} badges from ranked a join users u on u.id=a.user_id order by a.rank`);
        },
      );
    });
}
