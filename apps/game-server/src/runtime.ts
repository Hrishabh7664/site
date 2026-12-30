import type { Handoff, Input, Simulation } from "./contracts.js";

export type Factory = (handoff:Handoff)=>Simulation;
export type RoomEnd = 'completed' | 'abandoned';
export type RoomMetrics = {ticks:number;missedTicks:number;maxTickMs:number;sumTickMs:number;snapshotBytes:number;snapshotCount:number;maxSnapshotBytes:number;inputRejected:number};

export class RoomRuntime {
  readonly simulation:Simulation;
  readonly metrics:RoomMetrics={ticks:0,missedTicks:0,maxTickMs:0,sumTickMs:0,snapshotBytes:0,snapshotCount:0,maxSnapshotBytes:0,inputRejected:0};
  private readonly tickSamples:number[]=[];
  readonly connected=new Map<string,Set<string>>();
  private readonly lastSeq=new Map<string,number>();
  private readonly inputWindow=new Map<string,{since:number;count:number}>();
  private tickTimer?:NodeJS.Timeout;
  private snapshotTimer?:NodeJS.Timeout;
  private emptyTimer?:NodeJS.Timeout;
  private ending=false;
  readonly startedAt=new Date().toISOString();
  constructor(readonly handoff:Handoff,factory:Factory,private send:(userId:string,event:string,data:unknown)=>void,private end:(runtime:RoomRuntime,status:RoomEnd)=>Promise<void>){this.simulation=factory(handoff);}
  get closed(){return this.ending;}
  join(userId:string,socketId:string){
    if(this.ending)return false;
    clearTimeout(this.emptyTimer);this.emptyTimer=undefined;
    const sockets=this.connected.get(userId)??new Set<string>();
    if(!sockets.size){
      this.simulation.addPlayer(userId);
      this.lastSeq.delete(userId);
      this.inputWindow.delete(userId);
    }
    sockets.add(socketId);this.connected.set(userId,sockets);this.sendSnapshot(userId);return true;
  }
  leave(userId:string,socketId:string){
    const sockets=this.connected.get(userId);
    if(!sockets?.delete(socketId))return;
    this.lastSeq.delete(socketId);
    this.simulation.releaseInput?.(userId,socketId);
    if(sockets.size===0){this.connected.delete(userId);this.simulation.removePlayer(userId);}
    this.watchEmpty();
  }
  private watchEmpty(){
    if(this.ending||this.connected.size||this.emptyTimer)return;
    this.emptyTimer=setTimeout(()=>{
      this.emptyTimer=undefined;
      if(!this.connected.size)this.finish('abandoned');
    },3000);
  }
  private finish(status:RoomEnd){
    if(this.ending)return;
    this.stop();
    void this.end(this,status).catch(()=>console.error('Game room finalization failed'));
  }
  input(userId:string,raw:unknown,socketId?:string){const sockets=this.connected.get(userId);if(this.ending||!sockets||socketId&&!sockets.has(socketId)||!raw||typeof raw!=="object"){this.metrics.inputRejected++;return false;}const value=raw as Input;
    const perSocket=this.handoff.gameId==='chess'||this.handoff.gameId==='tankwars';
    const sequenceKey=perSocket&&socketId?socketId:userId;
    if(!Number.isSafeInteger(value.seq)||value.seq<0||value.seq<=(this.lastSeq.get(sequenceKey)??-1)){this.metrics.inputRejected++;return false;}
    if(value.angle!==undefined&&(!Number.isFinite(value.angle)||Math.abs(value.angle)>Math.PI*2)){this.metrics.inputRejected++;return false;}
    for(const n of [value.moveX,value.moveY])if(n!==undefined&&(!Number.isFinite(n)||Math.abs(n)>1)){this.metrics.inputRejected++;return false;}
    if(this.handoff.gameId==='tankwars'&&(!value.tankAction||!['press','hold','release'].includes(value.tankAction))){this.metrics.inputRejected++;return false;}
    const now=Date.now(),window=this.inputWindow.get(userId);const next=!window||now-window.since>=1000?{since:now,count:1}:{since:window.since,count:window.count+1};this.inputWindow.set(userId,next);
    if(next.count>45){this.metrics.inputRejected++;return false;}
    this.lastSeq.set(sequenceKey,value.seq);this.simulation.input(userId,value,socketId);
    if(this.simulation.snapshotRate===0){this.broadcastSnapshots();if(this.simulation.finished())this.finish('completed');}
    return true;
  }
  start(){if(this.tickTimer||this.ending)return;this.watchEmpty();const tickMs=1000/this.simulation.tickRate;let next=performance.now()+tickMs;
    const tick=()=>{if(this.ending)return;const now=performance.now();if(now-next>tickMs){this.metrics.missedTicks+=Math.floor((now-next)/tickMs);next=now;}
      if(!this.connected.size){next=now+tickMs;this.tickTimer=setTimeout(tick,tickMs);return;}
      const begin=performance.now();try{this.simulation.tick(tickMs/1000);}catch{this.finish('abandoned');return;}
      const duration=performance.now()-begin;this.metrics.ticks++;this.metrics.maxTickMs=Math.max(this.metrics.maxTickMs,duration);this.metrics.sumTickMs+=duration;this.tickSamples.push(duration);if(this.tickSamples.length>300)this.tickSamples.shift();
      if(this.simulation.snapshotRate===0)this.broadcastSnapshots();
      if(this.simulation.finished()){this.finish('completed');return;}
      if(Date.now()-Date.parse(this.startedAt)>=this.handoff.config.durationSeconds*1000){
        this.finish(this.handoff.gameId==='chess'?'abandoned':'completed');return;
      }
      next+=tickMs;this.tickTimer=setTimeout(tick,Math.max(0,next-performance.now()));};
    if(this.simulation.tickRate>0)this.tickTimer=setTimeout(tick,tickMs);
    const interval=1000/this.simulation.snapshotRate;
    if(Number.isFinite(interval))this.snapshotTimer=setInterval(()=>this.broadcastSnapshots(),interval);
  }
  tickP95(){if(!this.tickSamples.length)return 0;const sorted=[...this.tickSamples].sort((a,b)=>a-b);return sorted[Math.ceil(sorted.length*.95)-1]??0;}
  private sendSnapshot(id:string){const snap={...(this.simulation.snapshot(id) as object),serverTime:Date.now()};const bytes=Buffer.byteLength(JSON.stringify(snap));this.metrics.snapshotBytes+=bytes;this.metrics.snapshotCount++;this.metrics.maxSnapshotBytes=Math.max(this.metrics.maxSnapshotBytes,bytes);this.send(id,"game:snapshot",snap);}
  private broadcastSnapshots(){for(const id of this.connected.keys())this.sendSnapshot(id);}
  stop(){this.ending=true;clearTimeout(this.tickTimer);clearInterval(this.snapshotTimer);clearTimeout(this.emptyTimer);this.tickTimer=undefined;this.snapshotTimer=undefined;this.emptyTimer=undefined;}
}
