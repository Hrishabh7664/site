import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PaperSimulation, CELLS } from '../dist/paper/index.js';

const players=Array.from({length:40},(_,i)=>({id:`paper-${i}`,username:`p${i}`,displayName:`P${i}`}));
test('territory simulation sends a full grid then changed cells only',()=>{
  const game=new PaperSimulation({players});game.addPlayer(players[0].id);
  const initial=game.snapshot(players[0].id);
  assert.equal(initial.full,true);
  assert.equal(initial.chunks.reduce((sum,chunk)=>sum+chunk.cells.length,0),CELLS);
  for(let n=0;n<12;n++)game.tick(1/20);
  const update=game.snapshot(players[0].id);
  assert.equal(update.full,false);
  assert.ok(update.chunks.reduce((sum,chunk)=>sum+chunk.cells.length,0)<CELLS);
  assert.equal(update.players.length,40);
  assert.equal(game.result().length,40);
});

test('closed trail captures enclosed cells on the server',()=>{
  const game=new PaperSimulation({players:[players[0]]});
  const id=players[0].id;
  const move=(x,y,cells)=>{game.input(id,{seq:1,moveX:x,moveY:y});for(let i=0;i<cells*3;i++)game.tick(1/20);};
  const before=game.result()[0].score;
  move(1,0,4);move(0,1,4);move(-1,0,4);move(0,-1,2);
  assert.ok(game.result()[0].score>before);
});
