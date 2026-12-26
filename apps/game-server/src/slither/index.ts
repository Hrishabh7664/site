import type { Handoff, Input, Simulation } from "../contracts.js";
import { createGame, stepGame, type GameState, type PlayerInput } from "./model.js";

export class SlitherSimulation implements Simulation {
  readonly gameId="slither";
  readonly tickRate=30;
  readonly snapshotRate=15;
  private state:GameState;
  private readonly inputs:Record<string,PlayerInput>={};
  private readonly visibleFood=new Map<string,Map<string,string>>();
  constructor(private readonly handoff:Handoff){this.state=createGame(handoff.players);}
  addPlayer(id:string){this.visibleFood.delete(id);}
  removePlayer(id:string){delete this.inputs[id];}
  input(id:string,input:Input){if(!this.handoff.players.some(p=>p.id===id))return;this.inputs[id]={angle:input.angle??this.inputs[id]?.angle??0,boost:input.boost===true};}
  tick(dt:number){this.state=stepGame(this.state,this.inputs,dt);}
  snapshot(id:string){const me=this.state.snakes.find(s=>s.id===id);const head=me?.body[0];
    const nearby=(x:number,y:number)=>!head||Math.abs(x-head.x)<1200&&Math.abs(y-head.y)<900;
    // Rendered trails need the head, a few evenly spaced points, and the tail.
    // Collision still uses the full authoritative body in the simulation.
    const snakes=this.state.snakes.filter(s=>s.id===id||nearby(s.body[0]?.x??0,s.body[0]?.y??0)).map(s=>{
      const body=s.body.filter((_,index)=>index===0||index%4===0||index===s.body.length-1).flatMap(p=>[Math.round(p.x),Math.round(p.y)]);
      return [s.id,s.displayName,s.color,body,Math.round(s.angle*1000)/1000,s.score,s.alive?1:0,s.boosting?1:0,Math.round(s.energy)] as const;
    });
    const food=this.state.food.filter(f=>nearby(f.x,f.y));
    const previous=this.visibleFood.get(id),current=new Map(food.map(f=>[f.id,`${f.x}:${f.y}:${f.value}`]));this.visibleFood.set(id,current);
    const fullFood=!previous;
    const changedFood=fullFood?food:food.filter(f=>previous.get(f.id)!==current.get(f.id));
    const removedFoodIds=previous?[...previous.keys()].filter(key=>!current.has(key)):[];
    const ranked=[...this.state.snakes].sort((a,b)=>b.score-a.score);
    return {tick:this.state.tick,snakes,food:changedFood,fullFood,removedFoodIds,winnerId:this.state.winnerId,totalAlive:this.state.snakes.filter(s=>s.alive).length,rank:ranked.findIndex(s=>s.id===id)+1,leaderboard:ranked.slice(0,5).map(({id,displayName,color,score})=>({id,displayName,color,score}))};
  }
  finished(){return this.state.winnerId!==null;}
  result(){const winnerId=this.state.winnerId,ranked=[...this.state.snakes].sort((a,b)=>winnerId?(a.id===winnerId?-1:b.id===winnerId?1:b.score-a.score):b.score-a.score),best=ranked[0]?.score??0,tied=ranked.filter(snake=>snake.score===best).length;return ranked.map((snake,index)=>({userId:snake.id,score:snake.score,rank:winnerId?index+1:1+ranked.filter(other=>other.score>snake.score).length,winner:winnerId?snake.id===winnerId:tied===1&&snake.score===best}));}
}
