import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { once } from "node:events";
const { io } = createRequire(
  new URL("../../web/package.json", import.meta.url),
)("socket.io-client");
const base = process.argv[2] || process.env.BASE_URL || "http://localhost:8080";
const password = randomBytes(20).toString("hex") + "a1";
const suffix = [...randomBytes(8)]
  .map((x) => String.fromCharCode(97 + (x % 26)))
  .join("");
const account = (first) => ({
  email:
    first +
    "." +
    suffix +
    "_it_" +
    (new Date().getFullYear() - 1) +
    "@tsdcem.ac.in",
  password,
});
async function api(
  path,
  user,
  body,
  status = 200,
  method = body ? "POST" : "GET",
  headers = {},
) {
  const res = await fetch(base + "/api/" + path, {
    method,
    headers: {
      ...(user ? { Authorization: "Bearer " + user.token } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  assert.equal(
    res.status,
    status,
    method + " " + path + " " + res.status + " " + (data.error?.code ?? ""),
  );
  return data;
}
assert((await api("health")).ok);
assert((await api("games")).some((g) => g.id === "slither"));
await api("games", null, null, 403, "GET", {
  Origin: "https://outside.invalid",
});
const a = await api("auth/register", null, account("arjun"));
const b = await api("auth/register", null, account("sita"));
const c = await api("auth/register", null, account("maya"));
for (const email of [
  "arjun.sharma_it_2023@gmail.com",
  account("test").email.toUpperCase(),
])
  assert.equal(
    (await api("auth/register", null, { email, password }, 400)).error.code,
    "INVALID_COLLEGE_EMAIL",
  );
const login = await api("auth/login", null, account("arjun"));
assert.equal((await api("auth/me", a)).branchCode, "IT");
const rotated = await api("auth/refresh", null, {
  refreshToken: login.refreshToken,
});
await api("auth/refresh", null, { refreshToken: login.refreshToken }, 401);
await api("auth/me", rotated, null, 401);
console.log("Auth, origin and reuse checks passed");
const p = await api("posts", a, {
  content: "Hello",
  category: "general",
  isAnonymous: true,
});
assert.equal(p.author, null);
assert(!("author_id" in p));
assert(
  (await api("posts", b)).items.some((x) => x.id === p.id && x.author === null),
);
const vote = "posts/" + p.id + "/vote";
await api(vote, a, { value: 1 }, 403);
for (const [value, score] of [
  [1, 1],
  [1, 0],
  [1, 1],
  [-1, -1],
])
  assert.equal((await api(vote, b, { value })).score, score);
await api("posts/" + p.id + "/comments", b, { content: "reply" });
await api("moderation/posts/" + p.id + "/author", b, null, 403);
const confession = await api("confessions", a, { content: "Anonymous" });
await api("confessions/" + confession.id + "/vote", b, { value: 1 });
assert(!("author_id" in (await api("confessions/top-today", b)).confession));
const corner = await api("college-corner", a, {
  title: "Question",
  body: "Can we play?",
});
await api(
  "college-corner/" + corner.id + "/respond",
  b,
  { content: "Yes" },
  403,
);
await api(
  "college-corner/" + corner.id + "/status",
  a,
  { status: "resolved" },
  200,
  "PATCH",
);
await api("reports", c, { targetType: "post", targetId: p.id, reason: "test" });
await api(
  "profile/me",
  a,
  { bio: "test", privacy: { showFriends: false }, interestTags: ["coding"] },
  200,
  "PATCH",
);
await api("profile/" + a.user.username + "/friends", b, null, 403);
assert((await api("users/search?q=" + b.user.username, a)).length);
const request = await api("friends/requests", a, { userId: b.user.id });
await api("friends/requests/" + request.id + "/accept", b, {});
assert.equal((await api("friends", a))[0].id, b.user.id);
await api("posts", a, {
  category: "branch",
  scope: "branch",
  content: "Next post",
});
const first = await api("posts?limit=1", a);
assert.equal(
  (
    await api(
      "posts?limit=1&cursor=" +
        encodeURIComponent(first.nextCursor) +
        "&asOf=" +
        first.asOf,
      a,
    )
  ).items[0].id,
  p.id,
);
assert((await api("posts?sort=trending", a)).items.length);
assert((await api("notifications", b)).items.length);
const group = await api("conversations", a, {
  type: "group",
  memberIds: [b.user.id],
  name: "Test",
});
await api(
  "conversations/" + group.id + "/members",
  b,
  { memberIds: [c.user.id] },
  403,
);
await api("conversations/" + group.id + "/members", a, {
  memberIds: [c.user.id],
});
await api(
  "conversations/" + group.id + "/members/" + c.user.id,
  a,
  null,
  200,
  "DELETE",
);
await api("conversations/" + group.id + "/messages", c, null, 403);
console.log("Social and privacy checks passed");
const bad = io(base, { reconnection: false, transports: ["websocket"] });
await once(bad, "connect_error", { signal: AbortSignal.timeout(5000) });
bad.close();
const socket = io(base, {
  auth: { token: b.token },
  transports: ["websocket"],
  reconnection: false,
});
try {
  await once(socket, "connect", { signal: AbortSignal.timeout(5000) });
  const dm = await api("conversations", a, {
    type: "dm",
    memberIds: [b.user.id],
  });
  assert.equal(
    dm.id,
    (await api("conversations", b, { type: "dm", memberIds: [a.user.id] })).id,
  );
  const path = "conversations/" + dm.id + "/messages";
  await api(path, c, null, 403);
  const received = once(socket, "message:new", {
    signal: AbortSignal.timeout(5000),
  });
  const sent = await api(path, a, { content: "hi" });
  assert.equal((await received)[0].id, sent.id);
  assert.equal((await api(path, b)).items[0].id, sent.id);
  await api("conversations", b);
  const gameId = "slither";
  const room = await api("rooms", a, {
    gameId,
    map: "Arena 1",
    mode: "ffa",
    visibility: "public",
    maxPlayers: 2,
  });
  const link = "rooms/" + room.code + "/";
  await api("rooms/code/" + room.code, b);
  await api(link + "join", b, {});
  await api(link + "ready", b, {});
  const handoff = await api(link + "start", a, {});
  const result = {
    gameId,
    sessionId: handoff.sessionId,
    winnerId: a.user.id,
    players: [a, b].map((x, i) => ({
      userId: x.user.id,
      score: 5 - i,
      rank: i + 1,
      stats: {},
    })),
  };
  await api("session/result", b, result, 403);
  assert.deepEqual(
    await api("session/result", a, result),
    await api("session/result", a, result),
  );
  for (const scope of ["all", "weekly", "monthly"])
    for (const suffix of ["gaming/overall?", "gaming?gameId=slither&"])
      assert(
        (await api("leaderboards/" + suffix + "scope=" + scope, a)).some(
          (x) => x.user_id === a.user.id && x.points === 100,
        ),
      );
  await api("leaderboards/academic", a);
  await api("leaderboards/community", a);
  await api(link + "leave", a, {});
  await api(link + "leave", b, {});
  const quick = await api("matchmaking/quick", a, { gameId });
  await api("rooms/" + quick.joined.code + "/leave", a, {});
  await api("auth/logout", b, {});
  await api("auth/me", b, null, 401);
  console.log("Chat, rooms, results, rankings and logout passed");
} finally {
  socket.close();
}
if (process.argv.includes("--fixtures")) {
  assert.equal(base, "http://127.0.0.1:18080");
  const { execFileSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const psql = (input) =>
    execFileSync(
      "docker",
      [
        "compose",
        "--env-file",
        "apps/server/dist/.env",
        "-p",
        "campuscheck",
        "exec",
        "-T",
        "postgres",
        "psql",
        "-U",
        "arcade",
        "-d",
        "campus_arcade",
        "-v",
        "ON_ERROR_STOP=1",
      ],
      { input, cwd: fileURLToPath(new URL("../../../", import.meta.url)) },
    );
  const extra = ["neha", "ravi", "alex", "riya"];
  psql(`update users set role='moderator' where username='maya.${suffix}';
 insert into academic_records(user_id,semester,gpa,verified) select id,1,9.9,true from users where username='arjun.${suffix}';
 ${extra
   .map(
     (
       first,
     ) => `insert into users(email,username,display_name,branch_code,branch_name,admission_year,year_number,year_label,password_hash,profile_picture_url)
 select '${account(first).email}','${first}.${suffix}','${first}',branch_code,branch_name,admission_year,year_number,year_label,password_hash,profile_picture_url from users where username='arjun.${suffix}';`,
   )
   .join("\n")}`);
  assert.equal(
    (await api("moderation/posts/" + p.id + "/author", c)).author_id,
    a.user.id,
  );
  assert.equal(
    (await api("moderation/confessions/" + confession.id + "/author", c))
      .author_id,
    a.user.id,
  );
  const other = await api("confessions", a, { content: "Hide this" });
  const voters = [c];
  for (const first of extra)
    voters.push(await api("auth/login", null, account(first)));
  await api("auth/login", null, account("arjun"), 429);
  for (const voter of voters)
    await api("confessions/" + other.id + "/vote", voter, { value: -1 });
  assert(!(await api("confessions", a)).items.some((x) => x.id === other.id));
  psql(`update users set role='official' where username='maya.${suffix}';`);
  const question = await api("college-corner", a, {
    title: "Test",
    body: "Official reply?",
  });
  assert(
    (
      await api("college-corner/" + question.id + "/respond", c, {
        content: "Yes",
      })
    ).is_official,
  );
  assert.equal(
    (await api("college-corner/" + question.id, a)).status,
    "response_received",
  );
  await api(
    "college-corner/" + question.id + "/status",
    a,
    { status: "resolved" },
    200,
    "PATCH",
  );
  assert(
    (await api("leaderboards/academic?limit=49", a)).some(
      (x) => x.user_id === a.user.id && x.badges.includes("campus_elite"),
    ),
  );
  const reported = await api("posts", a, { category: "general", content: "Report test" });
  for (const voter of voters) {
    await api("reports", voter, { targetType: "post", targetId: reported.id, reason: "Fixture" });
  }
  await api("posts/" + reported.id, a, null, 404);
  assert((await api("users/" + a.user.username + "/stats", a)).badges.includes("campus_elite"));
  await api("auth/change-password", voters[1], { currentPassword: password, newPassword: password + "2" });
  await api("auth/me", voters[1], null, 401);
  for (let i = 1; i < 60; i++) await api(vote, c, { value: 1 });
  await api(vote, c, { value: 1 }, 429);
  console.log(
    "Moderation, five downvotes, official response, academic flair and both rate limits passed",
  );
}
