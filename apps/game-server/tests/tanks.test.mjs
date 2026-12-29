import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TanksSimulation } from '../dist/tanks/index.js';

function game(count=2,map='Dust') {
  const room=new TanksSimulation({players:Array.from({length:count},(_,i)=>({id:'tank-'+i})), config:{map}});
  for (let i=0;i<count;i++) room.addPlayer('tank-'+i);
  tick(room,62);
  assert.equal(room.snapshot().phase,'playing');
  return room;
}
function tick(room,count) {
  for(let i=0;i<count;i++) room.tick(1/30);
}
function shot(room,tank,angle) {
  // Pin the server-side state to arrange deterministic collision cases.
  room.players[tank].angle=angle;
  room.input('tank-'+tank,{seq:1,fire:true});
}

test('a single fire action consumes one shell and dashes in the server direction',()=>{
  const room=game();
  const initial=room.snapshot().players[0];
  tick(room,15);
  assert.ok(room.snapshot().players[0].angle>initial.angle);
  room.input('tank-0',{seq:1,moveX:1,angle:Math.PI});
  assert.equal(room.snapshot().players[0].x,initial.x);
  room.players[0].y=72;
  room.players[0].angle=0;
  room.input('tank-0',{seq:2,fire:true,moveX:-1,angle:Math.PI});
  room.input('tank-0',{seq:3,fire:true});
  tick(room,8);
  const state=room.snapshot();
  assert.ok(state.players[0].x>initial.x+45);
  assert.equal(state.players[0].ammo,2);
  assert.ok(state.projectiles[0].vx>0);
  tick(room,28);
  assert.equal(room.snapshot().players[0].ammo,3);
});

test('projectiles clash, wood breaks, and steel survives without tank tunnelling',()=>{
  const room=game();
  const [red,blue]=room.players;
  Object.assign(red,{x:200,y:100});
  Object.assign(blue,{x:350,y:100});
  shot(room,0,0);
  shot(room,1,Math.PI);
  tick(room,7);
  assert.equal(room.snapshot().projectiles.length,0);
  assert.ok(room.snapshot().players.every(tank=>tank.alive));
  Object.assign(red,{x:330,y:230});
  shot(room,0,0);
  tick(room,8);
  assert.equal(room.snapshot().obstacles[2].hp,1);
  assert.ok(red.x<=356);
  shot(room,0,0);
  tick(room,12);
  assert.equal(room.snapshot().obstacles.some(box=>box.id===2),false);
  Object.assign(blue,{x:122,y:255,ammo:3});
  shot(room,1,0);
  tick(room,10);
  assert.equal(room.snapshot().obstacles.find(box=>box.id===0).hp,1);
  assert.ok(blue.x<146);
});

test('last survivor scores once, the arena resets, and three rounds produce trusted rankings',()=>{
  const room=game();
  room.obstacles.find(box=>box.kind==='wood').hp=0;
  for (let round=1;round<=3;round++) {
    shot(room,0,0);
    tick(room,32);
    const finished=room.snapshot();
    assert.equal(finished.phase,'intermission');
    assert.equal(finished.roundWinner,'tank-0');
    assert.equal(finished.players[0].score,round);
    assert.equal(finished.players[1].alive,false);
    room.input('tank-1',{seq:2,fire:true});
    assert.equal(room.snapshot().players[1].ammo,3);
    tick(room,139);
    if (round<3) {
      const next=room.snapshot();
      assert.equal(next.round,round+1);
      assert.equal(next.phase,'playing');
      assert.equal(next.players[1].alive,true);
      assert.equal(next.obstacles.filter(box=>box.kind==='wood').length,4);
    }
  }
  assert.equal(room.finished(),true);
  assert.deepEqual(room.result().map(({score,rank,winner})=>[score,rank,winner]),[[3,1,true],[0,2,false]]);
});

test('four participants play independently of other rooms and a timer draw awards no win',()=>{
  const four=game(4,'Bunker'), two=game();
  assert.equal(four.snapshot().players.length,4);
  assert.equal(new Set(four.snapshot().players.map(tank=>tank.color)).size,4);
  shot(four,0,0);
  tick(four,50);
  assert.equal(four.snapshot().players.filter(tank=>tank.alive).length,3);
  assert.equal(four.snapshot().phase,'playing');
  assert.equal(two.snapshot().players[1].alive,true);
  tick(four,1200);
  assert.equal(four.snapshot().roundWinner,null);
  assert.ok(four.result().every(player=>!player.winner && player.score===0));
  assert.throws(()=>game(1),/TANKS_REQUIRES/);
  assert.throws(()=>game(5),/TANKS_REQUIRES/);
});
