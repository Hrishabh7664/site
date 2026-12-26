import type { Handoff, Input, Simulation } from "../contracts.js";

export const WIDTH=96,HEIGHT=64,CELLS=WIDTH*HEIGHT,CHUNK=16;
type Participant={id:string;index:number;x:number;y:number;dx:number;dy:number;step:number;alive:boolean;respawn:number;score:number;territory:number};
export type CellChange=[index:number,owner:number,trail:number];
const inBounds=(x:number,y:number)=>x>=0&&x<WIDTH&&y>=0&&y<HEIGHT;
const at=(x:number,y:number)=>y*WIDTH+x;

export class PaperSimulation implements Simulation {
  readonly gameId="paperio";readonly tickRate=20;readonly snapshotRate=10;
  readonly owner=new Uint8Array(CELLS);readonly trail=new Uint8Array(CELLS);
  private readonly version=new Uint32Array(CELLS);
  private revision=0;
  private readonly lastRevision=new Map<string,number>();
  private readonly players:Participant[];
  private readonly pending=new Set<number>();
  constructor(handoff:Handoff){this.players=handoff.players.map((p,index)=>({id:p.id,index:index+1,x:8+(index%10)*8,y:8+Math.floor(index/10)*13,dx:1,dy:0,step:0,alive:true,respawn:0,score:0,territory:0}));
    for(const p of this.players)this.spawn(p);}
  private mark(index:number){this.version[index]=++this.revision;}
  private setOwner(index:number,value:number){if(this.owner[index]!==value){this.owner[index]=value;this.mark(index);}}
  private setTrail(index:number,value:number){if(this.trail[index]!==value){this.trail[index]=value;this.mark(index);}}
  private spawn(p:Participant){p.alive=true;p.respawn=0;p.x=Math.max(3,Math.min(WIDTH-4,p.x));p.y=Math.max(3,Math.min(HEIGHT-4,p.y));for(let y=p.y-2;y<=p.y+2;y++)for(let x=p.x-2;x<=p.x+2;x++){this.setOwner(at(x,y),p.index);this.setTrail(at(x,y),0);}}
  addPlayer(id:string){this.lastRevision.delete(id);}
  removePlayer(_id:string){}
  input(id:string,input:Input){const p=this.players.find(item=>item.id===id);if(!p)return;const x=Math.sign(input.moveX??0),y=Math.sign(input.moveY??0);if(x===0&&y===0)return;if(Math.abs(x)>=Math.abs(y)){p.dx=x;p.dy=0;}else{p.dx=0;p.dy=y;}}
  private eliminate(p:Participant){if(!p.alive)return;p.alive=false;p.respawn=60;for(let i=0;i<CELLS;i++)if(this.trail[i]===p.index)this.setTrail(i,0);}
  private capture(p:Participant){const outside=new Uint8Array(CELLS),queue=new Int32Array(CELLS);let head=0,tail=0;
    const add=(index:number)=>{if(outside[index]||this.owner[index]===p.index||this.trail[index]===p.index)return;outside[index]=1;queue[tail++]=index;};
    for(let x=0;x<WIDTH;x++){add(at(x,0));add(at(x,HEIGHT-1));}for(let y=1;y<HEIGHT-1;y++){add(at(0,y));add(at(WIDTH-1,y));}
    while(head<tail){const index=queue[head++]!,x=index%WIDTH,y=Math.floor(index/WIDTH);if(x>0)add(index-1);if(x<WIDTH-1)add(index+1);if(y>0)add(index-WIDTH);if(y<HEIGHT-1)add(index+WIDTH);}
    for(let i=0;i<CELLS;i++){if(this.trail[i]===p.index){this.setTrail(i,0);this.setOwner(i,p.index);}else if(!outside[i])this.setOwner(i,p.index);}
  }
  tick(_dt:number){for(const p of this.players){if(!p.alive){if(--p.respawn<=0)this.spawn(p);continue;}if(++p.step<3)continue;p.step=0;
      const nx=p.x+p.dx,ny=p.y+p.dy;if(!inBounds(nx,ny)){this.eliminate(p);continue;}const index=at(nx,ny),trailOwner=this.trail[index];
      if(trailOwner){const victim=this.players[trailOwner-1];if(victim)this.eliminate(victim);if(victim===p)continue;}
      p.x=nx;p.y=ny;
      if(this.owner[index]===p.index){if(this.trail.includes(p.index))this.pending.add(p.index);}else this.setTrail(index,p.index);
      for(const other of this.players)if(other!==p&&other.alive&&other.x===p.x&&other.y===p.y)this.eliminate(other);
    }
    // One bounded flood fill per tick keeps captures from starving other rooms.
    const first=this.pending.values().next().value as number|undefined;if(first){this.pending.delete(first);const player=this.players[first-1];if(player?.alive)this.capture(player);}
    const counts=new Uint16Array(this.players.length+1);for(const cell of this.owner)if(cell)counts[cell]!++;
    for(const p of this.players){p.territory=counts[p.index]??0;p.score=p.territory;}
  }
  snapshot(id:string){const previous=this.lastRevision.get(id);this.lastRevision.set(id,this.revision);const full=previous===undefined;
    const chunks=new Map<number,CellChange[]>();for(let i=0;i<CELLS;i++)if(full||this.version[i]!>(previous??-1)){const x=i%WIDTH,y=Math.floor(i/WIDTH),chunk=Math.floor(y/CHUNK)*Math.ceil(WIDTH/CHUNK)+Math.floor(x/CHUNK),list=chunks.get(chunk)??[];list.push([i,this.owner[i]!,this.trail[i]!]);chunks.set(chunk,list);}
    const ranked=[...this.players].sort((a,b)=>b.score-a.score);return {gameId:this.gameId,width:WIDTH,height:HEIGHT,full,chunks:[...chunks.entries()].map(([id,cells])=>({id,cells})),players:this.players.map(p=>({id:p.id,index:p.index,x:p.x,y:p.y,alive:p.alive,score:p.score})),leaderboard:ranked.slice(0,5).map(p=>({id:p.id,score:p.score})),rank:ranked.findIndex(p=>p.id===id)+1};
  }
  result(){const ranked=[...this.players].sort((a,b)=>b.score-a.score),best=ranked[0]?.score??0,tied=ranked.filter(player=>player.score===best).length;return ranked.map(player=>({userId:player.id,score:player.score,rank:1+ranked.filter(other=>other.score>player.score).length,winner:tied===1&&player.score===best}));}
  finished(){return false;}
}
