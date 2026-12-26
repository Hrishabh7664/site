import type { Handoff, Input, Simulation } from "../contracts.js";

export const ARENA={width:1200,height:800};
export type Obstacle={x:number;y:number;width:number;height:number};
export const MAPS:Record<string,Obstacle[]>={
  Dust:[{x:440,y:260,width:90,height:280},{x:670,y:260,width:90,height:280},{x:540,y:100,width:120,height:70},{x:540,y:630,width:120,height:70}],
  Bunker:[{x:260,y:190,width:90,height:160},{x:850,y:190,width:90,height:160},{x:260,y:450,width:90,height:160},{x:850,y:450,width:90,height:160},{x:530,y:300,width:140,height:200}]
};
type Tank={id:string;x:number;y:number;angle:number;hp:number;alive:boolean;respawn:number;score:number;team:number;cooldown:number};
type Projectile={id:number;x:number;y:number;vx:number;vy:number;ownerId:string;team:number;life:number};
const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));
const hitBox=(x:number,y:number,r:number,box:Obstacle)=>x+r>box.x&&x-r<box.x+box.width&&y+r>box.y&&y-r<box.y+box.height;

export class TanksSimulation implements Simulation {
  readonly gameId="tankwars";readonly tickRate=30;readonly snapshotRate=20;
  private readonly players:Tank[];
  private readonly inputs=new Map<string,Input>();
  private projectiles:Projectile[]=[];
  private nextProjectile=1;
  readonly obstacles:Obstacle[];
  constructor(private readonly handoff:Handoff){this.obstacles=MAPS[handoff.config.map]??MAPS.Dust!;
    this.players=handoff.players.map((player,index)=>({id:player.id,x:90+(index%4)*340,y:index<4?110:690,angle:index<4?Math.PI/2:-Math.PI/2,hp:100,alive:true,respawn:0,score:0,team:handoff.config.mode==="team"?index%2:index,cooldown:0}));}
  addPlayer(_id:string){}
  removePlayer(id:string){this.inputs.delete(id);}
  input(id:string,value:Input){if(!this.players.some(player=>player.id===id))return;this.inputs.set(id,value);}
  private blocked(x:number,y:number,r:number){return x<r||y<r||x>ARENA.width-r||y>ARENA.height-r||this.obstacles.some(box=>hitBox(x,y,r,box));}
  tick(dt:number){const step=clamp(dt,0,0.05);
    for(const tank of this.players){if(!tank.alive){tank.respawn-=step;if(tank.respawn<=0){tank.alive=true;tank.hp=100;tank.x=90+Math.random()*(ARENA.width-180);tank.y=90+Math.random()*(ARENA.height-180);if(this.blocked(tank.x,tank.y,22)){tank.x=90;tank.y=110;}}continue;}
      const input=this.inputs.get(tank.id);const mx=input?.moveX??0,my=input?.moveY??0,norm=Math.max(1,Math.hypot(mx,my)),nx=tank.x+mx/norm*150*step,ny=tank.y+my/norm*150*step;
      if(!this.blocked(nx,tank.y,22))tank.x=nx;if(!this.blocked(tank.x,ny,22))tank.y=ny;
      if(input?.angle!==undefined)tank.angle=input.angle;
      tank.cooldown=Math.max(0,tank.cooldown-step);
      if(input?.fire===true&&tank.cooldown===0){tank.cooldown=.4;const dx=Math.cos(tank.angle),dy=Math.sin(tank.angle);this.projectiles.push({id:this.nextProjectile++,x:tank.x+dx*28,y:tank.y+dy*28,vx:dx*470,vy:dy*470,ownerId:tank.id,team:tank.team,life:2.5});}
    }
    const remaining:Projectile[]=[];for(const shot of this.projectiles){shot.x+=shot.vx*step;shot.y+=shot.vy*step;shot.life-=step;if(shot.life<=0||this.blocked(shot.x,shot.y,5))continue;
      const victim=this.players.find(tank=>tank.alive&&tank.id!==shot.ownerId&&(this.handoff.config.mode!=="team"||tank.team!==shot.team)&&(tank.x-shot.x)**2+(tank.y-shot.y)**2<27**2);
      if(victim){victim.hp=Math.max(0,victim.hp-25);if(victim.hp===0){victim.alive=false;victim.respawn=3;const attacker=this.players.find(tank=>tank.id===shot.ownerId);if(attacker)attacker.score++;}continue;}remaining.push(shot);
    }this.projectiles=remaining;
  }
  snapshot(_id:string){return{gameId:this.gameId,width:ARENA.width,height:ARENA.height,obstacles:this.obstacles,players:this.players.map(({id,x,y,angle,hp,alive,score,team})=>({id,x,y,angle,hp,alive,score,team})),projectiles:this.projectiles.map(({id,x,y})=>({id,x,y})),mode:this.handoff.config.mode};}
  result(){if(this.handoff.config.mode==="team"){const totals=new Map<number,number>();for(const tank of this.players)totals.set(tank.team,(totals.get(tank.team)??0)+tank.score);const best=Math.max(...totals.values()),winning=[...totals].filter(([,score])=>score===best);return this.players.map(tank=>({userId:tank.id,score:tank.score,rank:best===totals.get(tank.team)?1:2,winner:winning.length===1&&winning[0]![0]===tank.team}));}
    const ranked=[...this.players].sort((a,b)=>b.score-a.score),best=ranked[0]?.score??0,tied=ranked.filter(tank=>tank.score===best).length;return ranked.map(tank=>({userId:tank.id,score:tank.score,rank:1+ranked.filter(other=>other.score>tank.score).length,winner:tied===1&&tank.score===best}));}
  finished(){return false;}
}
