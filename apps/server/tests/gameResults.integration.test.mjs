import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { interruptFailedMatches, recordMatchStart, recordMatchResult, ResultError } from '../dist/gameResults.js';
import { pool, redis } from '../dist/db/clients.js';

after(async()=>{redis.disconnect();await pool.end();});

test('match results are transactional, participant bound and idempotent', {skip:!process.env.TEST_GAME_RESULTS,timeout:10000},async()=>{
  const client=await pool.connect();
  try{await client.query('BEGIN');const users=await client.query("SELECT id FROM users WHERE email_verified_at IS NOT NULL OR access_approved_at IS NOT NULL ORDER BY id LIMIT 2");assert.equal(users.rows.length,2);
    const ids=users.rows.map(row=>String(row.id)),sessionId=randomUUID(),serverId='test-owner';
    const handoff={sessionId,gameId:'slither',roomCode:'TST999',connection:{serverId},config:{map:'Arena 1',mode:'ffa'},players:ids.map(id=>({id}))};
    await recordMatchStart(handoff,client);
    const startedAt=new Date().toISOString(),endedAt=new Date(Date.now()+1000).toISOString();
    const result={sessionId,gameId:'slither',roomCode:'TST999',startedAt,endedAt,status:'completed',players:[{userId:ids[0],score:5,rank:1,winner:true},{userId:ids[1],score:2,rank:2,winner:false}]};
    assert.deepEqual(await recordMatchResult(result,serverId,client),{idempotent:false});
    assert.deepEqual(await recordMatchResult(result,serverId,client),{idempotent:true});
    await assert.rejects(()=>recordMatchResult({...result,players:[{...result.players[0],score:999},result.players[1]]},serverId,client),error=>error instanceof ResultError&&error.code==='RESULT_CONFLICT');
    const rows=await client.query('SELECT status FROM game_matches WHERE id=$1',[sessionId]);assert.equal(rows.rows[0].status,'completed');
    const participants=await client.query('SELECT score::float8 AS score,rank,winner FROM game_match_participants WHERE match_id=$1 ORDER BY rank',[sessionId]);assert.deepEqual(participants.rows.map(row=>row.score),[5,2]);
  }finally{await client.query('ROLLBACK');client.release();}
});

test('a lost room owner interrupts the durable match and clears lobby references', {
  skip: !process.env.GUILD_ISOLATED_TEST_STACK || !process.env.TEST_GAME_RESULTS,
  timeout: 10000,
}, async () => {
  const sessionId = randomUUID();
  const code = randomUUID().replaceAll('-', '').slice(0, 6).toUpperCase();
  const serverId = 'missing-' + code.toLowerCase();
  const users = await pool.query('SELECT id FROM users WHERE email_verified_at IS NOT NULL ORDER BY id LIMIT 2');
  const players = users.rows.map(({ id }) => ({ id }));
  assert.equal(players.length, 2);
  const ownerKey = `game:session:${sessionId}:owner`;
  const roomKey = `room:${code}`;
  const gameRooms = 'game:slither:rooms';
  const quickRooms = 'quickmatch:slither';
  try {
    await recordMatchStart({
      sessionId, gameId: 'slither', roomCode: code, connection: { serverId },
      config: { map: 'Arena 1', mode: 'ffa' }, players,
    });
    await redis.multi().set(ownerKey, serverId + ':lost-boot', 'EX', 60)
      .set(roomKey, JSON.stringify({ sessionId, code, gameId: 'slither', players }), 'EX', 60)
      .sadd(gameRooms, code).sadd(quickRooms, code).exec();
    await pool.query("UPDATE game_matches SET started_at=now()-interval '1 minute' WHERE id=$1", [sessionId]);
    await interruptFailedMatches();
    const result = await pool.query('SELECT status FROM game_matches WHERE id=$1', [sessionId]);
    assert.equal(result.rows[0]?.status, 'interrupted');
    assert.equal(await redis.exists(ownerKey, roomKey), 0);
    assert.equal(await redis.sismember(gameRooms, code), 0);
    assert.equal(await redis.sismember(quickRooms, code), 0);
    const resultCount = await pool.query('SELECT count(*)::int AS count FROM game_match_participants WHERE match_id=$1 AND winner', [sessionId]);
    assert.equal(resultCount.rows[0].count, 0);
  } finally {
    await pool.query('DELETE FROM game_matches WHERE id=$1', [sessionId]);
    await redis.multi().del(ownerKey, roomKey).srem(gameRooms, code).srem(quickRooms, code).exec();
  }
});
