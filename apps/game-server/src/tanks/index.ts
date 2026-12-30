import type { Handoff, Input, Simulation } from "../contracts.js";
import { advanceBodies, type DiscBody } from './physics.js';
import { getTankMap, makeCover, type Obstacle, type TankMap } from './maps.js';
import { advanceTitan, spawnTitan, TITAN_BONUS, TITAN_COLOR, TITAN_HEALTH, TITAN_ID, TITAN_SPEED, type Titan } from './titan.js';

const TANK_RADIUS = 22;
const SHELL_RADIUS = 5;
const ROUND_COUNT = 3;
const ROUND_SECONDS = 40;
const MAX_AMMO = 3;
const RELOAD_SECONDS = 1.1;
const HOLD_DELAY = .15;
const HOLD_LEASE = .38;
const DRIVE_SPEED = 215;
const PHYSICS_STEPS = 4;
const SPIN = 2.22;
const TAU = Math.PI * 2;

type Press = { source?: string; elapsed: number; lease: number };
type Tank = DiscBody & { id: string; color: number; angle: number; spin: number; alive: boolean; score: number; ammo: number; reload: number; press: Press | null; moving: boolean };
type Shell = { id: number; x: number; y: number; vx: number; vy: number; ownerId: string; color: number };
type Effect = { id: number; x: number; y: number; kind: 'fire' | 'impact' | 'wood' | 'tank'; color: number; angle?: number; life: number };
type Phase = 'waiting' | 'countdown' | 'playing' | 'intermission' | 'finished';
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(value, low));
const distanceSquared = (ax: number, ay: number, bx: number, by: number) => (ax-bx)**2 + (ay-by)**2;
const touches = (x: number, y: number, radius: number, box: Obstacle) =>
  distanceSquared(x, y, clamp(x, box.x, box.x + box.width), clamp(y, box.y, box.y + box.height)) < radius**2;
const outside = (x: number, y: number, r: number, arena:TankMap) =>
  x < r || x > arena.width-r || y < r || y > arena.height-r;

export class TanksSimulation implements Simulation {
  readonly gameId = 'tankwars';
  readonly tickRate = 30;
  readonly snapshotRate = 20;
  private readonly players: Tank[];
  private readonly connected = new Set<string>();
  private obstacles: Obstacle[] = [];
  private titan: Titan | null = null;
  private projectiles: Shell[] = [];
  private effects: Effect[] = [];
  private nextId = 1;
  private phase: Phase = 'waiting';
  private timeLeft = 8;
  private round = 1;
  private roundWinner: string | null = null;
  private readonly map: string;
  private readonly arena: TankMap;

  constructor(handoff: Handoff) {
    if (handoff.players.length < 2 || handoff.players.length > 8) throw new Error('TANKS_REQUIRES_TWO_TO_EIGHT_PLAYERS');
    this.map = handoff.config.map;
    this.arena = getTankMap(this.map);
    this.players = handoff.players.map(({ id }, color) => ({
      id, color, x: 0, y: 0, vx: 0, vy: 0, radius: TANK_RADIUS, inverseMass: .4,
      angle: 0, spin: 1, alive: false, score: 0, ammo: MAX_AMMO, reload: 0, press: null, moving: false,
    }));
    this.resetArena();
  }

  private resetArena() {
    this.obstacles = makeCover(this.arena);
    this.titan = this.arena.boss ? spawnTitan(this.arena.boss) : null;
    this.projectiles = [];
    this.effects = [];
    this.roundWinner = null;
    for (const tank of this.players) {
      const seat = (tank.color + this.round - 1) % this.players.length;
      const spawns=this.arena.spawns;
      const { x, y } = spawns[Math.round(seat*spawns.length/this.players.length)]!;
      const angle = Math.atan2(this.arena.height/2-y,this.arena.width/2-x);
      Object.assign(tank,{x,y,vx:0,vy:0,angle,spin:1,alive:this.connected.has(tank.id),ammo:MAX_AMMO,reload:0,press:null,moving:false});
    }
  }

  addPlayer(id: string) {
    if (!this.players.some(tank => tank.id === id)) return;
    this.connected.add(id);
    if (this.phase === 'countdown') this.players.find(tank => tank.id === id)!.alive = true;
  }

  removePlayer(id: string) {
    this.connected.delete(id);
    const tank = this.players.find(player=>player.id===id);
    if (tank) this.release(tank,true);
  }

  releaseInput(id: string, socketId: string) {
    const tank = this.players.find(player=>player.id===id);
    if (tank?.press?.source===socketId) this.release(tank,true);
  }

  private release(tank: Tank, stop=false) {
    tank.press = null;
    if (stop) {
      tank.vx=0;
      tank.vy=0;
      tank.moving=false;
    }
  }

  private effect(x: number, y: number, kind: Effect['kind'], color = -1, angle?: number) {
    this.effects.push({ id: this.nextId++, x, y, kind, color, angle, life: .75 });
  }

  input(id: string, input: Input, socketId?: string) {
    if (this.phase !== 'playing' || !this.connected.has(id)) return;
    const tank = this.players.find(player => player.id === id);
    if (!tank?.alive) return;
    if (tank.press) {
      if (tank.press.source !== socketId) return;
      if (input.tankAction === 'release') this.release(tank);
      if (input.tankAction === 'hold') tank.press.lease = HOLD_LEASE;
      return;
    }
    if (input.tankAction !== 'press') return;
    tank.press = { source: socketId, elapsed: 0, lease: HOLD_LEASE };
    tank.spin *= -1;
    if (tank.ammo === 0) return;
    if (tank.ammo === MAX_AMMO) tank.reload = RELOAD_SECONDS;
    tank.ammo--;
    this.fire(id,tank.color,tank,tank.angle,670);
  }

  private fire(ownerId:string,color:number,body:DiscBody,angle:number,speed:number,offset=0) {
    const dx=Math.cos(angle), dy=Math.sin(angle);
    const x=body.x+dx*body.radius-dy*offset, y=body.y+dy*body.radius+dx*offset;
    this.effect(x,y,'fire',color,angle);
    this.projectiles.push({id:this.nextId++,x,y,vx:dx*speed,vy:dy*speed,ownerId,color});
  }

  private advanceControls(dt: number) {
    for (const tank of this.players) {
      if (!tank.alive) continue;
      if (tank.press) {
        tank.press.lease -= dt;
        tank.press.elapsed += dt;
        if (tank.press.lease <= 0) this.release(tank,true);
      }
      if (!tank.press) tank.angle = (tank.angle + tank.spin*SPIN*dt + TAU) % TAU;
      if (tank.ammo < MAX_AMMO) {
        tank.reload -= dt;
        if (tank.reload <= 0) {
          tank.ammo++;
          tank.reload += RELOAD_SECONDS;
        }
      }
    }
  }

  private advanceShells(dt: number) {
    // At 120 Hz a shell travels under six units per step, even when crossing another shell.
    const steps = Math.ceil(dt*120);
    for (let step = 0; step < steps && this.projectiles.length; step++) {
      const destroyed = new Set<number>();
      for (const shot of this.projectiles) {
        shot.x += shot.vx*dt/steps;
        shot.y += shot.vy*dt/steps;
        const box = this.obstacles.find(box => box.hp > 0 && touches(shot.x,shot.y,SHELL_RADIUS,box));
        if (box || outside(shot.x,shot.y,SHELL_RADIUS,this.arena)) {
          if (box?.destructible) box.hp--;
          this.effect(shot.x, shot.y, box?.hp === 0 ? 'wood' : 'impact', shot.color);
          destroyed.add(shot.id);
        }
      }
      for (const [index, shot] of this.projectiles.entries()) {
        if (destroyed.has(shot.id)) continue;
        const clash = this.projectiles.slice(index+1).find(other => !destroyed.has(other.id) &&
          other.ownerId !== shot.ownerId && distanceSquared(shot.x,shot.y,other.x,other.y) < (2*SHELL_RADIUS)**2);
        if (clash) {
          destroyed.add(shot.id);
          destroyed.add(clash.id);
          this.effect((shot.x+clash.x)/2,(shot.y+clash.y)/2,'impact',shot.color);
        }
      }
      const victims = new Set<Tank>();
      for (const shot of this.projectiles) {
        if (destroyed.has(shot.id)) continue;
        const titan=this.titan;
        if(titan && titan.hp>0 && shot.ownerId!==TITAN_ID &&
          distanceSquared(shot.x,shot.y,titan.x,titan.y)<(titan.radius+SHELL_RADIUS)**2) {
          destroyed.add(shot.id);
          titan.hp--;
          if(titan.hp===0) {
            const winner=this.players.find(player=>player.id===shot.ownerId);
            if(winner) winner.score+=TITAN_BONUS;
            titan.warning=null;
            this.effect(titan.x,titan.y,'tank',TITAN_COLOR);
          } else this.effect(shot.x,shot.y,'impact',TITAN_COLOR);
          continue;
        }
        const victim = this.players.find(tank => tank.alive && tank.id !== shot.ownerId &&
          distanceSquared(shot.x,shot.y,tank.x,tank.y) < (TANK_RADIUS+SHELL_RADIUS)**2);
        if (victim) {
          destroyed.add(shot.id);
          victims.add(victim);
        }
      }
      for (const victim of victims) {
        victim.alive = false;
        this.release(victim,true);
        this.effect(victim.x,victim.y,'tank',victim.color);
      }
      this.projectiles = this.projectiles.filter(shot => !destroyed.has(shot.id));
    }
  }

  tick(dt: number) {
    if (this.phase === 'finished') return;
    this.timeLeft -= dt;
    for (const effect of this.effects) effect.life -= dt;
    this.effects = this.effects.filter(effect => effect.life > 0);
    if (this.phase === 'waiting') {
      if (this.connected.size === this.players.length || this.timeLeft <= 0 && this.connected.size >= 2) {
        this.resetArena();
        this.phase = 'countdown';
        this.timeLeft = 2;
      }
      return;
    }
    if (this.phase === 'countdown') {
      if (this.timeLeft <= 0) {
        if (this.connected.size < 2) {
          this.phase = 'waiting';
          this.timeLeft = 0;
          return;
        }
        for (const tank of this.players) tank.alive = this.connected.has(tank.id);
        this.phase = 'playing';
        this.timeLeft = ROUND_SECONDS;
      }
      return;
    }
    if (this.phase === 'intermission') {
      if (this.timeLeft <= 0 && this.round === ROUND_COUNT) this.phase = 'finished';
      else if (this.timeLeft <= 0 && this.connected.size >= 2) {
        this.round++;
        this.resetArena();
        this.phase = 'countdown';
        this.timeLeft = 2;
      }
      return;
    }
    this.advanceControls(dt);
    const titan=this.titan;
    if(titan && titan.hp>0) {
      const opponents=this.players.filter(tank=>tank.alive&&this.connected.has(tank.id));
      const attack=advanceTitan(titan,this.arena,opponents,this.obstacles,dt);
      if(attack) for(const {angle,offset} of attack.shots) this.fire(TITAN_ID,attack.color,titan,angle,attack.speed,offset);
    }
    const start=this.players.map(({x,y})=>({x,y}));
    const step=dt/PHYSICS_STEPS;
    for(let i=0;i<PHYSICS_STEPS;i++){
      const bodies:Array<Tank|Titan>=this.players.filter(tank=>tank.alive);
      if(titan && titan.hp>0) bodies.push(titan);
      advanceBodies(bodies,this.obstacles.filter(box=>box.hp>0),this.arena,step,
        body=>'steering' in body?body.steering:body.press&&body.press.elapsed>=HOLD_DELAY?body.angle:null,
        body=>'steering' in body?TITAN_SPEED:DRIVE_SPEED);
      this.advanceShells(step);
    }
    for(const [index,tank] of this.players.entries()){
      const old=start[index]!;
      tank.moving=tank.alive&&distanceSquared(tank.x,tank.y,old.x,old.y)>.04;
    }
    const alive = this.players.filter(tank => tank.alive);
    if (this.timeLeft>0 && (alive.length>1 || alive.length===1 && titan && titan.hp>0)) return;
    this.roundWinner = alive.length === 1 ? alive[0]!.id : null;
    if (alive.length === 1) alive[0]!.score++;
    this.phase = 'intermission';
    this.timeLeft = 2.5;
    this.projectiles = [];
    for (const tank of this.players) this.release(tank,true);
  }

  snapshot(_id: string) {
    const titan=this.titan;
    return {
      gameId: this.gameId, width:this.arena.width,height:this.arena.height, map: this.map, round: this.round, totalRounds: ROUND_COUNT, maxAmmo: MAX_AMMO,
      phase: this.phase, seconds: Math.max(0, Math.ceil(this.timeLeft)), roundWinner: this.roundWinner,
      ...(titan ? {boss:{x:titan.x,y:titan.y,angle:titan.angle,hp:titan.hp,maxHp:TITAN_HEALTH,warning:titan.warning}} : {}),
      obstacles: this.obstacles.filter(box => box.hp > 0).map(({id,x,y,width,height,kind,hp})=>({id,x,y,width,height,kind,hp})),
      players: this.players.map(({ id, color, x, y, angle, alive, score, ammo, press, moving }) =>
        ({ id, color, x, y, angle, alive, score, ammo, pressed: press!==null, moving, online: this.connected.has(id) })),
      projectiles: this.projectiles.map(({ id, x, y, vx, vy, color }) => ({ id, x, y, vx, vy, color })),
      effects: this.effects.map(({ life: _, ...effect }) => effect),
    };
  }

  result() {
    const ranked = [...this.players].sort((a,b) => b.score-a.score);
    return ranked.map(tank => ({
      userId: tank.id, score: tank.score, rank: 1 + ranked.filter(other => other.score > tank.score).length,
      winner: tank.score > 0 && tank === ranked[0] && tank.score !== ranked[1]?.score,
    }));
  }

  finished() { return this.phase === 'finished'; }
}
