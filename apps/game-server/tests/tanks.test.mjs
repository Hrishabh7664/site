import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TanksSimulation } from '../dist/tanks/index.js';

const roster=Array.from({length:3},(_,i)=>({id:`tank-${i}`}));
const handoff=(mode='ffa',map='Dust')=>({players:roster,config:{mode,map}});
test('projectile damage, elimination and score are server computed',()=>{
  const game=new TanksSimulation(handoff());game.players[0].x=100;game.players[0].y=100;game.players[0].angle=0;game.players[1].x=250;game.players[1].y=100;
  game.input('tank-0',{seq:1,moveX:0,moveY:0,fire:true,angle:0});
  for(let n=0;n<70;n++)game.tick(1/30);
  assert.equal(game.players[1].alive,false);assert.equal(game.players[0].score,1);assert.equal(game.result()[0].winner,true);
  for(let n=0;n<100;n++)game.tick(1/30);
  assert.equal(game.players[1].alive,true);assert.equal(game.players[1].hp,100);
});
test('obstacles block movement and team damage is disabled',()=>{
  const game=new TanksSimulation(handoff('team'));
  game.players[0].x=400;game.players[0].y=300;game.input('tank-0',{seq:1,moveX:1,moveY:0,fire:false,angle:0});for(let n=0;n<30;n++)game.tick(1/30);
  assert.ok(game.players[0].x<=418);
  game.players[0].x=100;game.players[0].y=100;game.players[2].x=250;game.players[2].y=100;game.players[1].x=1000;game.players[1].y=700;
  game.input('tank-0',{seq:2,moveX:0,moveY:0,fire:true,angle:0});for(let n=0;n<50;n++)game.tick(1/30);
  assert.equal(game.players[2].hp,100);
});
test('team winners follow team scores, not individual rank',()=>{
  const game=new TanksSimulation(handoff('team'));game.players[0].score=2;game.players[1].score=1;game.players[2].score=0;
  const result=game.result();assert.equal(result.find(player=>player.userId==='tank-0').winner,true);assert.equal(result.find(player=>player.userId==='tank-2').winner,true);assert.equal(result.find(player=>player.userId==='tank-1').winner,false);
});
