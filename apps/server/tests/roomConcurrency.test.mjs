import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createRoom, getRoom, joinRoom, leaveRoom } from '../dist/services/roomService.js';
import { pool, redis } from '../dist/db/clients.js';

test('parallel room joins never overfill', {skip:!process.env.TEST_ROOM_CONCURRENCY,timeout:10000},async()=>{
  const fake=id=>({id,username:id,displayName:id,avatarUrl:'',flair:null});
  const host=fake(randomUUID()),joiners=Array.from({length:24},()=>fake(randomUUID()));
  const room=await createRoom(host,{gameId:'slither',map:'Arena 1',mode:'ffa',visibility:'private',maxPlayers:2});
  try{
    const results=await Promise.allSettled(joiners.map(user=>joinRoom(room.code,user)));
    assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
    const latest=await getRoom(room.code);
    assert.equal(latest.players.length,2);
    assert.equal(await redis.scard(`room:${room.code}:members`),2);
    for(const result of results)if(result.status==='rejected')assert.equal(result.reason.message,'ROOM_FULL');
  }finally{for(const user of joiners)await leaveRoom(room.code,user.id);await leaveRoom(room.code,host.id);await pool.end();redis.disconnect();}
});
