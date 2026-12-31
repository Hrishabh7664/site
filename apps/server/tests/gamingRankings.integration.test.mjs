import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { pool, redis } from '../dist/db/clients.js';
import { recordMatchStart } from '../dist/gameResults.js';
import { lockGamingRankings, updateGamingRankings } from '../dist/gamingRankings.js';

const base = process.env.TEST_API_BASE;
after(async () => { redis.disconnect(); await pool.end(); });

async function api(path, token, options = {}) {
  return fetch(base + '/api' + path, { ...options, headers: {
    ...(token ? { Authorization: 'Bearer ' + token } : {}),
    ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers,
  } });
}

async function login(key) {
  const response = await api('/auth/login', null, { method: 'POST', body: JSON.stringify({
    email: process.env[`TEST_${key}_EMAIL`], password: process.env[`TEST_${key}_PASSWORD`],
  }) });
  assert.equal(response.status, 200);
  return response.json();
}

test('trusted rankings count results once and apply filters, Elo, exclusions and privacy', { skip: !base || !process.env.TEST_PROFILE_EMAIL }, async () => {
  const [a, b] = await Promise.all([login('PROFILE'), login('SECOND')]);
  const [winner, opponent] = [a.user.id, b.user.id];
  const serverId = 'rankings-test-owner';
  const headers = { 'x-game-internal-secret': process.env.GAME_INTERNAL_SECRET, 'x-game-server-id': serverId };
  const submit = (result, internal = headers) => fetch('http://server:3000/api/internal/game/result', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...internal }, body: JSON.stringify(result),
  });
  async function begin(gameId, players, ageDays = 0) {
    const sessionId = randomUUID();
    await recordMatchStart({ sessionId, gameId, roomCode: 'RANK24', connection: { serverId },
      config: { map: 'Test', mode: gameId === 'chess' ? 'blitz' : 'ffa' }, players: players.map(player => ({ id: player.userId })) });
    const now = new Date(Date.now() - ageDays * 86400000).toISOString();
    if (ageDays) await pool.query('UPDATE game_matches SET started_at=$2 WHERE id=$1', [sessionId, now]);
    return { sessionId, gameId, roomCode: 'RANK24', status: 'completed', startedAt: now, endedAt: now, players };
  }
  const ranks = async (query = '', token = a.token) => {
    const response = await api('/leaderboards/gaming?' + query, token);
    assert.equal(response.status, 200);
    return response.json();
  };
  assert.equal((await api('/leaderboards/gaming', null)).status, 401);
  assert.equal((await api('/leaderboards/gaming?game=alien', a.token)).status, 400);
  const match = await begin('chess', [
    { userId: winner, winner: true, rank: 1, score: 1 }, { userId: opponent, winner: false, rank: 2, score: 0 },
  ]);
  assert.equal((await submit(match, {})).status, 403);
  const submissions = await Promise.all([submit(match), submit(match)]);
  assert.ok(submissions.every(response => response.status === 200));
  const decisions = await Promise.all(submissions.map(response => response.json()));
  assert.deepEqual(decisions.map(data => data.idempotent).sort(), [false, true]);
  assert.equal((await submit({ ...match, players: [{ ...match.players[0], score: 99 }, match.players[1]] })).status, 409);
  assert.deepEqual((await ranks('game=chess')).items.map(row => [row.id, row.rating, row.matches]), [[winner,1216,1],[opponent,1184,1]]);

  const draw = await begin('tankwars', [
    { userId: winner, winner: false, rank: 1, score: 7 }, { userId: opponent, winner: false, rank: 1, score: 7 },
  ], 40);
  assert.equal((await submit(draw)).status, 200);
  const solo = await begin('slither', [{ userId: winner, winner: true, rank: 1, score: 500 }]);
  assert.equal((await submit(solo)).status, 200);
  assert.deepEqual((await ranks('game=slither')).items, []);
  const totals = await ranks();
  const leader = totals.items[0];
  assert.deepEqual([leader.position,leader.matches,leader.wins,leader.losses,leader.draws,leader.winPercentage,leader.highestScore,leader.totalScore,leader.points],
    [1,2,1,0,1,50,7,8,4]);
  assert.equal(totals.items[1].losses,1);
  assert.ok(!('email' in leader) && !('name' in leader));
  for (const period of ['daily','weekly','monthly']) assert.deepEqual((await ranks('game=tankwars&period=' + period)).items, []);
  assert.equal((await ranks('scope=branch&branch=it')).items.length, 2);
  assert.equal((await ranks('scope=branch&branch=unknown')).items.length, 0);
  assert.equal((await ranks('limit=1')).nextOffset, 1);
  assert.equal((await ranks('limit=1&offset=1')).items[0].id, opponent);
  assert.deepEqual((await ranks('scope=friends')).items.map(row => row.id), [winner]);
  assert.equal((await api('/profile/me', b.token, { method: 'PATCH', body: '{"privacyProfile":"private"}' })).status, 200);
  assert.deepEqual((await ranks()).items.map(row => row.id), [winner]);
  assert.equal((await api('/profile/me', b.token, { method: 'PATCH', body: '{"privacyProfile":"college"}' })).status, 200);
  await pool.query('INSERT INTO user_blocks(blocker_id,blocked_id) VALUES($1,$2)', [opponent,winner]);
  assert.deepEqual((await ranks()).items.map(row => row.id), [winner]);
  await pool.query('DELETE FROM user_blocks WHERE blocker_id=$1 AND blocked_id=$2', [opponent,winner]);
  await pool.query('INSERT INTO friendships(user_low,user_high) VALUES(least($1::uuid,$2::uuid),greatest($1::uuid,$2::uuid))', [winner,opponent]);
  assert.equal((await ranks('scope=friends')).items.length,2);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await lockGamingRankings(client);
    await client.query("INSERT INTO leaderboard_exclusions(match_id,reason,created_by) VALUES($1,'Fixture exclusion',$2)", [match.sessionId,winner]);
    await updateGamingRankings(client,{replayChess:true});
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
  assert.deepEqual((await ranks('game=chess')).items,[]);
  assert.equal((await ranks()).items[0].matches,1);
});
