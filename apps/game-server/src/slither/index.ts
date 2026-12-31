import type { Handoff, Input, Simulation } from "../contracts.js";
import { createGame, stepGame, type Food, type GameState, type PlayerInput } from "./model.js";

export class SlitherSimulation implements Simulation {
  readonly gameId="slither";
  readonly tickRate=30;
  readonly snapshotRate=15;
  private state:GameState;
  private readonly inputs:Record<string,PlayerInput>={};
  private readonly visibleFood = new Map<string, Map<string, Food>>();
  private frame?: ReturnType<SlitherSimulation["buildFrame"]>;
  constructor(private readonly handoff:Handoff){this.state=createGame(handoff.players);}
  addPlayer(id:string){this.visibleFood.delete(id);}
  removePlayer(id:string){delete this.inputs[id];this.visibleFood.delete(id);}
  input(id:string,input:Input){if(!this.handoff.players.some(p=>p.id===id))return;this.inputs[id]={angle:input.angle??this.inputs[id]?.angle??0,boost:input.boost===true};}
  tick(dt:number){this.state=stepGame(this.state,this.inputs,dt);this.frame=undefined;}
  private buildFrame() {
    // Rendered trails need the head, a few evenly spaced points, and the tail.
    // Collision still uses the full authoritative body in the simulation.
    const snakes = this.state.snakes.map(s => {
      const body=s.body.filter((_,index)=>index===0||index%4===0||index===s.body.length-1).flatMap(p=>[Math.round(p.x),Math.round(p.y)]);
      const wire = [s.id,s.displayName,s.color,body,Math.round(s.angle*1000)/1000,s.score,s.alive?1:0,s.boosting?1:0,Math.round(s.energy)] as const;
      return { id: s.id, head: s.body[0], wire };
    });
    const ranked = [...this.state.snakes].sort((a, b) => b.score - a.score);
    return {
      snakes,
      ranks: new Map(ranked.map((snake, index) => [snake.id, index + 1])),
      leaderboard: ranked.slice(0, 5).map(({id, displayName, color, score}) => ({id, displayName, color, score})),
      totalAlive: ranked.filter(snake => snake.alive).length,
    };
  }
  snapshot(id: string) {
    const frame = this.frame ??= this.buildFrame();
    const head = frame.snakes.find(snake => snake.id === id)?.head;
    const nearby = (x: number, y: number) => !head || Math.abs(x - head.x) < 1200 && Math.abs(y - head.y) < 900;
    const snakes = frame.snakes.filter(snake => snake.id === id || nearby(snake.head?.x ?? 0, snake.head?.y ?? 0))
      .map(snake => snake.wire);
    const previous = this.visibleFood.get(id);
    const current = new Map<string, Food>();
    const food: Food[] = [];
    for (const item of this.state.food) {
      if (!nearby(item.x, item.y)) continue;
      current.set(item.id, item);
      // The simulation replaces food entries when they change and shares unchanged entries.
      if (previous?.get(item.id) !== item) food.push(item);
    }
    this.visibleFood.set(id, current);
    const removedFoodIds = previous ? [...previous.keys()].filter(key => !current.has(key)) : [];
    return {
      tick: this.state.tick, snakes, food, fullFood: !previous, removedFoodIds,
      winnerId: this.state.winnerId, totalAlive: frame.totalAlive,
      rank: frame.ranks.get(id) ?? 0, leaderboard: frame.leaderboard,
    };
  }
  finished(){return this.state.winnerId!==null;}
  result(){const winnerId=this.state.winnerId,ranked=[...this.state.snakes].sort((a,b)=>winnerId?(a.id===winnerId?-1:b.id===winnerId?1:b.score-a.score):b.score-a.score),best=ranked[0]?.score??0,tied=ranked.filter(snake=>snake.score===best).length;return ranked.map((snake,index)=>({userId:snake.id,score:snake.score,rank:winnerId?index+1:1+ranked.filter(other=>other.score>snake.score).length,winner:winnerId?snake.id===winnerId:tied===1&&snake.score===best}));}
}
