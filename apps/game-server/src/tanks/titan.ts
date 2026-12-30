import type { DiscBody } from './physics.js';
import type { Obstacle, TankMap } from './maps.js';

type Point = {x:number;y:number};
type Opponent = Point & {id:string};
type Attack = 'shot' | 'burst';
export const TITAN_HEALTH = 5;
export const TITAN_BONUS = 2;
export const TITAN_ID = 'iron-titan';
export const TITAN_COLOR = 8;
export const TITAN_BURST_COLOR = 9;
export const TITAN_SPEED = 40;
const TRACK_RANGE = 530;
const TURN_SPEED = .95;
const BURST_INTERVAL = 4;
const BURST_SPEED = 225;
const BURST_WARNING = .55;
const SHOT_WARNING = .42;
const TIMER_EPSILON = 1e-6;
const TAU = 2*Math.PI;
const STEERING = [0,.55,-.55,1.05,-1.05,1.58,-1.58,2.35,-2.35,Math.PI];
const distance = (a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const heading = (a:Point,b:Point)=>Math.atan2(b.y-a.y,b.x-a.x);

export type Titan = DiscBody & {
  angle:number; hp:number; cooldown:number; windup:number; burstIn:number;
  targetId:string|null; warning:Attack|null; steering:number|null; repath:number; waypoint:number;
};

export function spawnTitan(config:NonNullable<TankMap['boss']>):Titan {
  return {...config.spawn,vx:0,vy:0,radius:36,inverseMass:.17,angle:0,hp:TITAN_HEALTH,
    cooldown:1.45,windup:0,burstIn:BURST_INTERVAL,targetId:null,warning:null,steering:null,repath:0,waypoint:0};
}

// A segment is occluded when it enters an obstacle on both axes. Movement
// queries expand the box by the hull clearance; targeting uses shell clearance.
export function clearPath(from:Point,to:Point,cover:readonly Obstacle[],padding:number) {
  return !cover.some(box=>{
    if(box.hp<=0) return false;
    const dx=to.x-from.x, dy=to.y-from.y;
    const left=box.x-padding, right=box.x+box.width+padding;
    const top=box.y-padding, bottom=box.y+box.height+padding;
    if((!dx&&(from.x<left||from.x>right))||(!dy&&(from.y<top||from.y>bottom))) return false;
    const x1=dx?(left-from.x)/dx:-Infinity, x2=dx?(right-from.x)/dx:Infinity;
    const y1=dy?(top-from.y)/dy:-Infinity, y2=dy?(bottom-from.y)/dy:Infinity;
    return Math.max(0,Math.min(x1,x2),Math.min(y1,y2))<=Math.min(1,Math.max(x1,x2),Math.max(y1,y2));
  });
}

function steer(titan:Titan, aim:number, arena:TankMap, cover:readonly Obstacle[]) {
  for(const offset of STEERING) {
    const direction=aim+offset;
    const ahead={x:titan.x+Math.cos(direction)*53,y:titan.y+Math.sin(direction)*53};
    if(ahead.x<titan.radius||ahead.x>arena.width-titan.radius||ahead.y<titan.radius||ahead.y>arena.height-titan.radius) continue;
    // A hull already brushing cover can steer outward along the existing contact.
    const obstructed=cover.some(box=>{
      if(box.hp<=0) return false;
      const near=(point:Point)=>Math.hypot(Math.max(box.x-point.x,point.x-box.x-box.width,0),Math.max(box.y-point.y,point.y-box.y-box.height,0));
      const starting=near(titan);
      if(starting<titan.radius+2 && near(ahead)>starting+1) return false;
      return !clearPath(titan,ahead,[box],titan.radius+2);
    });
    if(!obstructed) return direction;
  }
  return null;
}

function turnTowards(titan:Titan, direction:number, dt:number) {
  const difference=Math.atan2(Math.sin(direction-titan.angle),Math.cos(direction-titan.angle));
  const turn=TURN_SPEED*dt;
  titan.angle=(titan.angle+Math.max(-turn,Math.min(turn,difference))+TAU)%TAU;
}

export function advanceTitan(titan:Titan, arena:TankMap, opponents:readonly Opponent[], cover:readonly Obstacle[], dt:number) {
  if(!opponents.length){titan.steering=null;return;}
  titan.cooldown=Math.max(0,titan.cooldown-dt);
  titan.burstIn-=dt;
  // Keep the burst cadence independent of aiming and line of sight.
  if(titan.burstIn<=TIMER_EPSILON){
    titan.burstIn+=BURST_INTERVAL;
    titan.warning=null;
    titan.steering=null;
    return {color:TITAN_BURST_COLOR,speed:BURST_SPEED,shots:Array.from({length:4},(_,index)=>
      ({angle:titan.angle+index*TAU/4,offset:0}))};
  }
  if(titan.burstIn<=BURST_WARNING){
    titan.warning='burst';
    titan.steering=null;
    return;
  }
  if(titan.warning==='shot'){
    const target=opponents.find(player=>player.id===titan.targetId);
    if(target) turnTowards(titan,heading(titan,target),dt);
    titan.steering=null;
    titan.windup-=dt;
    if(titan.windup>0) return;
    titan.warning=null;
    titan.targetId=null;
    titan.cooldown=1.85;
    if(target&&clearPath(titan,target,cover,5) && Math.abs(Math.sin((heading(titan,target)-titan.angle)/2))<.10) {
      return {color:TITAN_COLOR,speed:420,shots:[{angle:titan.angle,offset:-8},{angle:titan.angle,offset:8}]};
    }
    return;
  }

  titan.repath-=dt;
  if(titan.repath<=0){
    titan.repath=.15;
    const candidates=opponents.map(player=>({player,range:distance(titan,player)}))
      .filter(candidate=>candidate.range<=TRACK_RANGE && clearPath(titan,candidate.player,cover,5))
      .sort((a,b)=>a.range-b.range);
    const target=candidates[0];
    const patrol=arena.boss!.patrol;
    if(distance(titan,patrol[titan.waypoint]!)<58) titan.waypoint=(titan.waypoint+1)%patrol.length;
    if(target){
      titan.targetId=target.player.id;
      const aim=heading(titan,target.player);
      titan.steering=steer(titan,target.range>260?aim:target.range<160?aim+Math.PI:aim+Math.PI/2,arena,cover);
    } else {
      titan.targetId=null;
      titan.steering=steer(titan,heading(titan,patrol[titan.waypoint]!),arena,cover);
    }
  }
  const target=opponents.find(player=>player.id===titan.targetId);
  if(target){
    const angle=heading(titan,target);
    turnTowards(titan,angle,dt);
    if(titan.cooldown===0 && titan.burstIn>BURST_WARNING+SHOT_WARNING &&
      Math.abs(Math.sin((angle-titan.angle)/2))<.08 && clearPath(titan,target,cover,5)){
      titan.warning='shot';
      titan.windup=SHOT_WARNING;
      titan.steering=null;
    }
  } else {
    turnTowards(titan,titan.steering??titan.angle+1,dt);
  }
}
