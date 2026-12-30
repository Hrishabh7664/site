import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TanksSimulation } from '../dist/tanks/index.js';

const roster = count => Array.from({length:count},(_,i)=>({id:'tank-'+i}));
const create = (count,map='Dust') => new TanksSimulation({players:roster(count), config:{map}});
function tick(room,count) {
  for(let i=0;i<count;i++) room.tick(1/30);
}
function game(count=2,map='Dust') {
  const room=create(count,map);
  for(const player of roster(count)) room.addPlayer(player.id);
  tick(room,62);
  assert.equal(room.snapshot().phase,'playing');
  return room;
}
function control(room,index,tankAction,socketId='main') {
  room.input('tank-'+index,{seq:1,tankAction},socketId);
}
function shot(room,index,angle) {
  room.players[index].angle=angle;
  control(room,index,'press');
  control(room,index,'release');
}
const difference=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));

test('a short press fires once, reverses the server spin by 20% and does not move',()=>{
  const room=game(), initial=room.snapshot().players[0];
  tick(room,6);
  assert.ok(Math.abs(difference(room.players[0].angle,initial.angle)-.444)<.001);
  room.input(initial.id,{seq:1,moveX:1,angle:Math.PI});
  const heading=room.players[0].angle;
  control(room,0,'press');
  control(room,0,'press');
  tick(room,2);
  assert.equal(room.players[0].angle,heading);
  assert.equal(room.players[0].ammo,2);
  assert.equal(room.snapshot().projectiles.length,1);
  assert.equal(room.players[0].x,initial.x);
  control(room,0,'release');
  tick(room,6);
  assert.ok(Math.abs(difference(room.players[0].angle,heading)+.444)<.001);
  assert.equal(room.players[0].x,initial.x);
});

test('holds move continuously at a fixed heading, stop on release and do not fire on renewal',()=>{
  const room=game(), tank=room.players[0];
  tank.y=80;
  const start=tank.x;
  tank.angle=0;
  control(room,0,'press');
  tick(room,4);
  assert.equal(tank.x,start);
  for(let i=0;i<5;i++){
    control(room,0,'hold');
    tick(room,3);
    assert.equal(tank.angle,0);
  }
  assert.ok(tank.x>start+90);
  assert.equal(tank.ammo,2);
  assert.equal(room.snapshot().effects.filter(effect=>effect.kind==='fire').length,1);
  control(room,0,'release');
  const stop=tank.x;
  tick(room,21);
  assert.equal(tank.x,stop);
  assert.equal(tank.ammo,3);
  assert.equal(tank.moving,false);
});

test('an expired hold or detached controller releases movement and ignores stale renewals',()=>{
  const room=game(), tank=room.players[0];
  tank.angle=0;
  control(room,0,'press');
  tick(room,8);
  assert.equal(tank.moving,true);
  control(room,0,'release','other-tab');
  assert.equal(tank.moving,true);
  tick(room,5);
  const stopped=tank.x;
  control(room,0,'hold');
  tick(room,8);
  assert.equal(tank.x,stopped);
  control(room,0,'press');
  tick(room,6);
  room.releaseInput(tank.id,'main');
  assert.equal(tank.press,null);
  control(room,0,'press','other-tab');
  room.removePlayer(tank.id);
  assert.equal(tank.press,null);
  assert.equal(tank.moving,false);
});

test('projectiles clash, wood breaks, steel and tank collisions stop movement',()=>{
  const room=game();
  const [red,blue]=room.players;
  Object.assign(red,{x:200,y:100});
  Object.assign(blue,{x:350,y:100});
  shot(room,0,0);
  shot(room,1,Math.PI);
  tick(room,7);
  assert.equal(room.snapshot().projectiles.length,0);
  assert.ok(room.snapshot().players.every(tank=>tank.alive));
  Object.assign(red,{x:438,y:310,ammo:3,angle:0});
  control(room,0,'press');
  tick(room,8);
  assert.equal(room.snapshot().obstacles[2].hp,1);
  assert.ok(red.x<=456);
  control(room,0,'release');
  shot(room,0,0);
  tick(room,12);
  assert.equal(room.snapshot().obstacles.some(box=>box.id===2),false);
  Object.assign(blue,{x:229,y:329,ammo:3,angle:0});
  control(room,1,'press');
  tick(room,9);
  assert.equal(room.snapshot().obstacles.find(box=>box.id===0).hp,1);
  assert.ok(blue.x<=245);
});

test('last survivor scores once, the arena restores cover, and three rounds produce trusted rankings',()=>{
  const room=game();
  const woodCount=room.snapshot().obstacles.filter(box=>box.kind==='wood').length;
  room.obstacles.find(box=>box.kind==='wood').hp=0;
  for (let round=1;round<=3;round++) {
    const [red,blue]=room.players;
    shot(room,0,Math.atan2(blue.y-red.y,blue.x-red.x));
    tick(room,44);
    const finished=room.snapshot();
    assert.equal(finished.phase,'intermission');
    assert.equal(finished.roundWinner,'tank-0');
    assert.equal(finished.players[0].score,round);
    assert.equal(finished.players[1].alive,false);
    control(room,1,'press');
    assert.equal(room.snapshot().players[1].ammo,3);
    tick(room,135);
    if (round<3) {
      const next=room.snapshot();
      assert.equal(next.round,round+1);
      assert.equal(next.phase,'playing');
      assert.equal(next.players[1].alive,true);
      assert.equal(next.obstacles.filter(box=>box.kind==='wood').length,woodCount);
    }
  }
  assert.equal(room.finished(),true);
  assert.deepEqual(room.result().map(({score,rank,winner})=>[score,rank,winner]),[[3,1,true],[0,2,false]]);
});

test('2–8 seats leave clearance from walls, cover and each other on both maps',()=>{
  for(const map of ['Dust','Bunker']) {
    for(let count=2;count<=8;count++) {
      const room=game(count,map);
      const {players,width,height,obstacles}=room.snapshot();
      assert.equal(width*height,880000);
      assert.equal(new Set(players.map(tank=>tank.color)).size,count);
      for(const tank of players) {
        assert.ok(tank.x>66&&tank.y>66&&tank.x<width-66&&tank.y<height-66);
        for(const other of players.filter(player=>player!==tank)) assert.ok(Math.hypot(tank.x-other.x,tank.y-other.y)>220);
        for(const box of obstacles) {
          const dx=tank.x-Math.min(box.x+box.width,Math.max(box.x,tank.x));
          const dy=tank.y-Math.min(box.y+box.height,Math.max(box.y,tank.y));
          assert.ok(Math.hypot(dx,dy)>62);
        }
      }
    }
  }
  const eight=game(8,'Bunker'),two=game();
  shot(eight,0,0);
  tick(eight,1202);
  assert.equal(eight.snapshot().phase,'intermission');
  assert.equal(two.snapshot().phase,'playing');
  assert.ok(eight.result().every(player=>!player.winner&&player.score===0));
  assert.throws(()=>create(1),/TANKS_REQUIRES/);
  assert.throws(()=>create(9),/TANKS_REQUIRES/);
});
