import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SlitherSimulation } from '../dist/slither/index.js';

const players=Array.from({length:40},(_,i)=>({id:`student-${i}`,username:`student_${i}`,displayName:`Player ${i}`}));
test('40 player simulation owns movement, scores and per-player food deltas',()=>{
  const sim=new SlitherSimulation({players});
  sim.addPlayer(players[0].id);
  const first=sim.snapshot(players[0].id);
  assert.equal(first.fullFood,true);
  assert.equal(first.leaderboard.length,5);
  sim.input(players[0].id,{seq:1,angle:Math.PI/2,boost:true});
  sim.tick(1/30);
  const next=sim.snapshot(players[0].id);
  assert.equal(next.tick,1);
  assert.equal(next.fullFood,false);
  assert.equal(next.snakes.some(s=>s.id===players[0].id),true);
  assert.ok(next.food.length<=first.food.length);
  assert.equal(sim.result().length,40);
});
