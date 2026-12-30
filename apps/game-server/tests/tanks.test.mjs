import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TanksSimulation } from '../dist/tanks/index.js';
import { advanceBodies } from '../dist/tanks/physics.js';
import { getTankMap, makeCover } from '../dist/tanks/maps.js';
import { advanceTitan, clearPath, spawnTitan, TITAN_BURST_COLOR, TITAN_COLOR } from '../dist/tanks/titan.js';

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

test('all four arenas have eight clear spawns with traversable routes between them',()=>{
  for(const name of ['Dust','Scrapyard','Labyrinth','Iron Titan']) {
    const map=getTankMap(name), cover=makeCover(map);
    const clear=(x,y)=>x>=22&&y>=22&&x<=map.width-22&&y<=map.height-22&&cover.every(box=>
      Math.hypot(Math.max(box.x-x,x-box.x-box.width,0),Math.max(box.y-y,y-box.y-box.height,0))>=22);
    for(const point of map.spawns) assert.ok(clear(point.x,point.y),name+' spawn clearance');
    const step=10;
    const nearest=({x,y})=>[Math.round(x/step)*step,Math.round(y/step)*step];
    const queue=[nearest(map.spawns[0])], visited=new Set([queue[0].join(',')]);
    for(const [x,y] of queue) {
      for(const next of [[x+step,y],[x-step,y],[x,y+step],[x,y-step]]) {
        if(visited.has(next.join(','))||!clear(...next)) continue;
        visited.add(next.join(','));
        queue.push(next);
      }
    }
    assert.ok(map.spawns.every(spawn=>visited.has(nearest(spawn).join(','))),name+' connected routes');
    const full=game(8,name).snapshot();
    assert.equal(full.map,name);
    assert.equal(new Set(full.players.map(({x,y})=>x+','+y)).size,8);
    assert.equal(Boolean(full.boss),name==='Iron Titan');
  }
});

test('Scrapyard barrels move from tank contact, settle, and break with one shot',()=>{
  const room=game(2,'Scrapyard');
  const barrel=room.obstacles.find(box=>box.kind==='barrel');
  assert.ok(room.obstacles.filter(box=>box.inverseMass>0).length>20);
  assert.ok(barrel.inverseMass>room.obstacles.find(box=>box.kind==='wood').inverseMass);
  Object.assign(barrel,{x:270,y:80,vx:0,vy:0});
  Object.assign(room.players[0],{x:246,y:100,angle:0});
  // The initial press has no ammunition, so this contact can be isolated from shell damage.
  room.players[0].ammo=0;
  room.players[0].reload=20;
  control(room,0,'press');
  tick(room,10);
  assert.ok(barrel.x>270);
  control(room,0,'release');
  tick(room,30);
  assert.equal(barrel.vx,0);
  Object.assign(room.players[0],{x:barrel.x-55,y:barrel.y+barrel.height/2,ammo:3});
  shot(room,0,0);
  tick(room,4);
  assert.ok(!room.snapshot().obstacles.some(box=>box.id===barrel.id));
});

test('Iron Titan takes five player shell hits, pays one finishing bonus and respawns next round',()=>{
  const room=game(2,'Iron Titan');
  room.obstacles=[];
  assert.equal(room.snapshot().boss.hp,5);
  for(let i=0;i<6;i++) {
    const {x,y}=room.snapshot().boss;
    const shooter=room.players[i%2];
    Object.assign(shooter,{x:x+(i%2?62:-62),y,ammo:3});
    shot(room,i%2,i%2?Math.PI:0);
    tick(room,2);
    assert.equal(room.snapshot().boss.hp,Math.max(0,4-i));
    assert.deepEqual(room.snapshot().players.map(player=>player.score),i<4?[0,0]:[2,0]);
  }
  assert.equal(room.snapshot().effects.filter(effect=>effect.color===TITAN_COLOR&&effect.kind==='tank').length,1);
  room.players[1].alive=false;
  tick(room,140);
  assert.equal(room.snapshot().round,2);
  assert.equal(room.snapshot().boss.hp,5);
  assert.equal(room.result()[0].score,3);
  assert.equal(room.result().length,2);
});

test('Titan uses visible targets, slower steering and paired cannon fire',()=>{
  const map=getTankMap('Iron Titan'), titan=spawnTitan(map.boss);
  const close={id:'red',x:700,y:400}, far={id:'blue',x:815,y:565};
  const [wall]=makeCover(map);
  Object.assign(wall,{x:605,y:374,width:30,height:48});
  assert.equal(clearPath(titan,close,[wall],5),false);
  assert.equal(clearPath(titan,far,[wall],5),true);
  advanceTitan(titan,map,[close,far],[wall],1/30);
  assert.equal(titan.targetId,far.id);
  titan.repath=0;
  advanceTitan(titan,map,[far,close],[],1/30);
  assert.equal(titan.targetId,close.id);
  const attacks=[];
  for(let i=0;i<400;i++) {
    const attack=advanceTitan(titan,map,[far,close],[],1/30);
    if(attack?.color===TITAN_COLOR) attacks.push(attack);
  }
  assert.ok(attacks.length>0);
  assert.deepEqual(attacks[0].shots.map(shot=>shot.offset),[-8,8]);
  const room=game(2,'Iron Titan');
  const before=room.snapshot().boss;
  tick(room,32);
  const after=room.snapshot().boss;
  assert.ok(Math.hypot(before.x-after.x,before.y-after.y)>20);
  assert.ok(Math.hypot(before.x-after.x,before.y-after.y)<=32/30*40+.001);
  assert.ok(Math.abs(difference(after.angle,before.angle))<=32/30*.95+.001);
});

test('Titan telegraphs and fires a slower four-way burst every four seconds without line of sight',()=>{
  const map=getTankMap('Iron Titan'), titan=spawnTitan(map.boss);
  const opponent={id:'red',x:700,y:400};
  const [wall]=makeCover(map);
  Object.assign(wall,{x:605,y:374,width:30,height:48});
  for(let frame=0;frame<60;frame++) assert.equal(advanceTitan(titan,map,[],[wall],1/30),undefined);
  const bursts=[];
  for(let frame=1;frame<=360;frame++) {
    const wasCharging=titan.warning==='burst';
    const attack=advanceTitan(titan,map,[opponent],[wall],1/30);
    if(!attack) continue;
    assert.equal(attack.color,TITAN_BURST_COLOR);
    assert.equal(attack.speed,225);
    assert.ok(wasCharging);
    assert.equal(titan.steering,null);
    assert.equal(attack.shots.length,4);
    assert.ok(attack.shots.every(({angle},index)=>Math.abs(angle-attack.shots[0].angle-index*Math.PI/2)<.001));
    bursts.push(frame);
  }
  assert.deepEqual(bursts,[120,240,360]);
});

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

test('holds accelerate at a fixed heading, brake on release and do not fire on renewal',()=>{
  const room=game(), tank=room.players[0];
  tank.y=80;
  const start=tank.x;
  tank.angle=0;
  control(room,0,'press');
  tick(room,4);
  assert.equal(tank.x,start);
  tick(room,1);
  const initialSpeed=tank.vx;
  assert.ok(initialSpeed>0&&initialSpeed<90);
  for(let i=0;i<5;i++){
    control(room,0,'hold');
    tick(room,3);
    assert.equal(tank.angle,0);
  }
  assert.ok(tank.x>start+90);
  assert.ok(Math.abs(tank.vx-215)<.01);
  assert.equal(tank.ammo,2);
  assert.equal(room.snapshot().effects.filter(effect=>effect.kind==='fire').length,1);
  control(room,0,'release');
  const stop=tank.x;
  tick(room,21);
  assert.ok(tank.x>stop&&tank.x<stop+9);
  assert.equal(tank.vx,0);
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

test('projectiles clash, still break wood and cannot damage heavy steel',()=>{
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
  shot(room,0,0);
  tick(room,8);
  assert.equal(room.snapshot().obstacles[2].hp,1);
  assert.ok(red.x<=456);
  shot(room,0,0);
  tick(room,12);
  assert.equal(room.snapshot().obstacles.some(box=>box.id===2),false);
  Object.assign(blue,{x:229,y:329,ammo:3,angle:0});
  control(room,1,'press');
  tick(room,9);
  assert.equal(room.snapshot().obstacles.find(box=>box.id===0).hp,1);
  assert.ok(blue.x<=245);
});

const disc=(x,y)=>({x,y,radius:22,inverseMass:.4,vx:0,vy:0});
const box=(x,y,width,height,inverseMass=0)=>({x,y,width,height,inverseMass,vx:0,vy:0});
const arena={width:360,height:320};
function physics(tanks,cover,count,direction){
  for(let i=0;i<count;i++) advanceBodies(tanks,cover,arena,1/120,direction,215);
}

test('direct hits stop at a wall and angled hits slide along it without bouncing',()=>{
  const wall=box(150,40,22,215), tank=disc(94,90);
  physics([tank],[wall],120,()=>0);
  assert.ok(Math.abs(tank.x-128)<.01);
  assert.equal(tank.y,90);
  assert.ok(Math.abs(tank.vx)<.01);
  const angled=disc(97,100);
  physics([angled],[wall],75,()=>Math.PI/4);
  assert.ok(Math.abs(angled.x-128)<.02);
  assert.ok(angled.y>172);
  assert.ok(angled.vy>90);
  physics([angled],[wall],100,()=>null);
  assert.equal(angled.vy,0);
  assert.equal(wall.x,150);
});

test('corner contacts settle, recover when steering away, and allow rotation at rest',()=>{
  const tank=disc(74,74);
  physics([tank],[],120,()=>-3*Math.PI/4);
  assert.equal(tank.x,22);
  assert.equal(tank.y,22);
  physics([tank],[],45,()=>Math.PI/4);
  assert.ok(tank.x>58&&tank.y>58);

  const wall=box(150,95,35,95), overlapping=disc(160,142);
  physics([overlapping],[wall],2,()=>null);
  assert.ok(Math.abs(overlapping.x-128)<.002);
  const room=game();
  Object.assign(room.players[0],{x:22,y:22,angle:0});
  tick(room,10);
  assert.ok(Math.abs(room.players[0].angle-.74)<.001);
  assert.equal(room.players[0].x,22);
});

test('light cover transfers momentum, slows under friction, and stops against other cover and boundaries',()=>{
  const driver=disc(55,145), crate=box(110,124,36,42,.8), barrier=box(170,118,36,54,.32), wall=box(260,65,24,180);
  physics([driver],[crate,barrier,wall],70,()=>0);
  assert.ok(crate.x>135);
  assert.ok(crate.vx>0);
  const beforeBrake=crate.x;
  physics([driver],[crate,barrier,wall],100,()=>null);
  assert.ok(crate.x>beforeBrake);
  assert.equal(crate.vx,0);
  assert.ok(barrier.x>170);
  physics([driver],[crate,barrier,wall],400,()=>0);
  assert.ok(crate.x+crate.width<=barrier.x+.02);
  assert.ok(barrier.x+barrier.width<=wall.x+.02);
  assert.ok(driver.x+driver.radius<=crate.x+.02);
  assert.equal(wall.x,260);

  const onEdge=box(314,100,46,48,.8), behind=disc(255,124);
  physics([behind],[onEdge],160,()=>0);
  assert.equal(onEdge.x+onEdge.width,arena.width);
  assert.ok(behind.x+behind.radius<=onEdge.x+.01);
});

test('simultaneous tank collisions remain separated, stable and deterministic',()=>{
  const run=()=>{
    const left=disc(80,150), right=disc(280,150), upper=disc(180,50);
    const crate=box(160,130,40,40,.8), players=[left,right,upper];
    for(let i=0;i<270;i++) {
      physics(players,[crate],1,tank=>tank===left?0:tank===right?Math.PI:Math.PI/2);
      for(const [index,tank] of players.entries()) {
        const dx=tank.x-Math.min(crate.x+crate.width,Math.max(crate.x,tank.x));
        const dy=tank.y-Math.min(crate.y+crate.height,Math.max(crate.y,tank.y));
        assert.ok(Math.hypot(dx,dy)>=21.98);
        for(const other of players.slice(index+1)) assert.ok(Math.hypot(tank.x-other.x,tank.y-other.y)>=43.98);
      }
    }
    assert.ok(crate.y>180);
    physics(players,[crate],180,()=>null);
    assert.ok(players.every(tank=>Math.hypot(tank.vx,tank.vy)<.001));
    return {players,crate};
  };
  assert.deepEqual(run(),run());

  const a=disc(75,140), b=disc(275,140);
  physics([a,b],[],200,tank=>tank===a?0:Math.PI);
  assert.ok(Math.abs(b.x-a.x-44)<.01);
  assert.ok(Math.abs(a.vx)<.01&&Math.abs(b.vx)<.01);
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

test('2–8 seats leave clearance from walls, cover and each other on every arena',()=>{
  for(const map of ['Dust','Scrapyard','Labyrinth','Iron Titan','Bunker']) {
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
