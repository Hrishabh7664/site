import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { reserveGameServer } from '../dist/services/roomService.js';
import { pool, redis } from '../dist/db/clients.js';

after(async()=>{redis.disconnect();await pool.end();});

test('atomic capacity reservation balances two owners without overfilling', {skip:!process.env.TEST_GAME_ALLOCATION,timeout:10000},async()=>{
  const suffix=randomUUID().slice(0,8),ids=[`test-a-${suffix}`,`test-b-${suffix}`],sessions=Array.from({length:3},()=>randomUUID());process.env.GAME_PUBLIC_SERVER_IDS=ids.join(',');
  try{for(const id of ids)await redis.set(`gameserver:instance:${id}`,JSON.stringify({id,bootId:randomUUID(),capacity:1,rooms:0,draining:false}), 'EX',30);
    const outcomes=await Promise.allSettled(sessions.map(session=>reserveGameServer(session,30)));
    assert.equal(outcomes.filter(result=>result.status==='fulfilled').length,2);
    assert.deepEqual(new Set(outcomes.filter(result=>result.status==='fulfilled').map(result=>result.value)),new Set(ids));
    assert.equal(outcomes.find(result=>result.status==='rejected')?.reason.message,'GAME_SERVER_UNAVAILABLE');
    for(const id of ids)assert.equal(await redis.zcard(`gameserver:instance:${id}:rooms`),1);
  }finally{await redis.del(...ids.flatMap(id=>[`gameserver:instance:${id}`,`gameserver:instance:${id}:rooms`]),...sessions.map(session=>`game:session:${session}:owner`));}
});
