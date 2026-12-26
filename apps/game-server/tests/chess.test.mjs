import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChessSimulation } from '../dist/chess/index.js';

const handoff={players:[{id:'white'},{id:'black'}],config:{mode:'blitz'}};
const play=(game,id,from,to)=>game.input(id,{seq:1,from,to});
test('chess rejects illegal and out of turn moves and detects checkmate',()=>{
  const game=new ChessSimulation(handoff);
  play(game,'black','e7','e5');assert.equal(game.snapshot('white').moves.length,0);
  play(game,'white','f2','f3');play(game,'white','g2','g4');assert.equal(game.snapshot('white').moves.length,1);
  play(game,'black','e7','e5');play(game,'white','g2','g4');play(game,'black','d8','h4');
  assert.equal(game.finished(),true);assert.equal(game.snapshot('white').reason,'checkmate');
  assert.equal(game.result().find(player=>player.userId==='black').winner,true);
});
test('chess detects repetition draw and resignation',()=>{
  const game=new ChessSimulation(handoff);
  for(let round=0;round<2;round++){play(game,'white','g1','f3');play(game,'black','g8','f6');play(game,'white','f3','g1');play(game,'black','f6','g8');}
  assert.equal(game.snapshot('white').outcome,'draw');assert.equal(game.result()[0].score,0.5);
  const resigned=new ChessSimulation(handoff);resigned.input('white',{seq:1,resign:true});assert.equal(resigned.result()[1].winner,true);
});
test('chess clock runs on server time',()=>{
  const game=new ChessSimulation(handoff);game.lastClockAt=Date.now()-301000;game.tick(1);
  assert.equal(game.snapshot('white').reason,'clock');assert.equal(game.result()[1].winner,true);
});
