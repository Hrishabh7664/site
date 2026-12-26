export type Player = { id:string; username:string; displayName:string; avatarUrl:string; flair:string|null; isHost:boolean; ready:boolean };
export type Room = { id:string; code:string; gameId:string; visibility:"public"|"private"; hostId:string; map:string; mode:string; maxPlayers:number; status:"waiting"|"starting"; players:Player[]; createdAt:number };
export type Handoff = { sessionId:string; gameId:string; roomCode:string; hostId:string; connection:{mode:"server_authoritative";serverId:string;socketPath:string}; players:Array<Omit<Player,"ready">>; config:{map:string;mode:string;maxPlayers:number;durationSeconds:number} };
export type BodyPoint={x:number;y:number};
export type Snake={id:string;username:string;displayName:string;color:string;body:BodyPoint[];angle:number;score:number;alive:boolean;boosting:boolean;energy:number};
export type Food={id:string;x:number;y:number;color:string;value:number;phase:number};
export type GameState={tick:number;snakes:Snake[];food:Food[];winnerId:string|null;totalAlive?:number;rank?:number;leaderboard?:Array<Pick<Snake,"id"|"displayName"|"color"|"score">>};
export type PlayerInput={angle:number;boost:boolean};
export const WORLD={width:2600,height:1800};
export const PALETTE=["#8bff57","#42d9ff","#ff59d0","#ffd166","#a78bfa","#ff795d","#7ef9cf","#b8ff3d"];
const SEGMENT_GAP=5.6;
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v));
const wrapAngle=(v:number)=>Math.atan2(Math.sin(v),Math.cos(v));
export function createGame(players:Array<Pick<Player,"id"|"username"|"displayName">>,seed=Date.now()):GameState{
 const snakes:Snake[]=players.map((p,i)=>{const angle=(Math.PI*2*i)/Math.max(1,players.length);const x=WORLD.width/2+Math.cos(angle)*270;const y=WORLD.height/2+Math.sin(angle)*220;const color=PALETTE[i%PALETTE.length]!;const body=Array.from({length:38},(_,n)=>({x:x-Math.cos(angle)*n*SEGMENT_GAP,y:y-Math.sin(angle)*n*SEGMENT_GAP}));return{id:p.id,username:p.username,displayName:p.displayName,color,body,angle,score:0,alive:true,boosting:false,energy:100};});
 let state={tick:0,snakes,food:[] as Food[],winnerId:null as string|null};let x=seed>>>0;const rand=()=>{x=(1664525*x+1013904223)>>>0;return x/4294967296;};state.food=Array.from({length:115},(_,i)=>({id:`orb-${i}`,x:80+rand()*(WORLD.width-160),y:80+rand()*(WORLD.height-160),color:PALETTE[Math.floor(rand()*PALETTE.length)]!,value:1,phase:rand()*Math.PI*2}));return state;
}
export function stepGame(state:GameState,inputs:Record<string,PlayerInput>,dt:number,aiIds:string[]=[]):GameState{
 if(state.winnerId)return state;
 // Snake history points and food entries are immutable. Copy only the arrays
 // that this tick can change instead of cloning hundreds of objects per frame.
 const out:GameState={tick:state.tick+1,snakes:state.snakes.map(s=>({...s,body:s.body.slice()})),food:state.food.slice(),winnerId:state.winnerId};const step=clamp(dt,0,0.05);
 for(const snake of out.snakes){if(!snake.alive)continue;let input=inputs[snake.id]??{angle:snake.angle,boost:false};if(aiIds.includes(snake.id)){const target=out.food.reduce((best,f)=>Math.hypot(f.x-snake.body[0]!.x,f.y-snake.body[0]!.y)<Math.hypot(best.x-snake.body[0]!.x,best.y-snake.body[0]!.y)?f:best,out.food[0]??{x:WORLD.width/2,y:WORLD.height/2,id:"",color:"",value:1,phase:0});let angle=Math.atan2(target.y-snake.body[0]!.y,target.x-snake.body[0]!.x);const near=out.snakes.find(other=>other.id!==snake.id&&other.alive&&Math.hypot(other.body[0]!.x-snake.body[0]!.x,other.body[0]!.y-snake.body[0]!.y)<170);if(near)angle=Math.atan2(snake.body[0]!.y-near.body[0]!.y,snake.body[0]!.x-near.body[0]!.x);input={angle,boost:false};}
  snake.angle+=clamp(wrapAngle(input.angle-snake.angle),-4.5*step,4.5*step);snake.boosting=input.boost&&snake.energy>1&&snake.score>1;snake.energy=clamp(snake.energy+(snake.boosting?-27:15)*step,0,100);const speed=snake.boosting?212:142;const head=snake.body[0]!;const next={x:head.x+Math.cos(snake.angle)*speed*step,y:head.y+Math.sin(snake.angle)*speed*step};snake.body.unshift(next);const targetLength=38+Math.min(260,snake.score*5);if(snake.body.length>targetLength)snake.body.length=targetLength;
  if(next.x<22||next.y<22||next.x>WORLD.width-22||next.y>WORLD.height-22)snake.alive=false;
  if(snake.alive){for(const other of out.snakes){if(!other.alive)continue;const start=other.id===snake.id?10:8;for(let i=start;i<other.body.length;i+=2){const p=other.body[i]!;if(Math.hypot(p.x-next.x,p.y-next.y)<15){snake.alive=false;break;}}if(!snake.alive)break;}}
  if(!snake.alive){
   const dropCount=Math.min(32,Math.ceil(snake.body.length/8));
   const stride=Math.max(1,Math.floor(snake.body.length/dropCount));
   for(let i=0;i<dropCount;i++){const point=snake.body[Math.min(snake.body.length-1,i*stride)]!;out.food.push({id:`drop-${out.tick}-${snake.id}-${i}`,x:point.x,y:point.y,color:snake.color,value:Math.max(1,Math.floor(stride/18)),phase:(i*2.399)%Math.PI*2});}
  }
  if(snake.alive){const eaten=out.food.findIndex(f=>Math.hypot(f.x-next.x,f.y-next.y)<23);if(eaten>=0){snake.score+=out.food[eaten]!.value;const f=out.food[eaten]!;out.food[eaten]={id:`orb-${out.tick}-${snake.id}`,x:48+Math.random()*(WORLD.width-96),y:48+Math.random()*(WORLD.height-96),color:f.color,value:1,phase:Math.random()*Math.PI*2};}}
 }
 const alive=out.snakes.filter(s=>s.alive);out.winnerId=alive.length===1&&out.snakes.length>1?alive[0]!.id:null;return out;
}
