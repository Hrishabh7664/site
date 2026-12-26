import type { Handoff, Input, Simulation } from "./contracts.js";

export type Factory = (handoff:Handoff)=>Simulation;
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
  private ending=false;
  readonly startedAt=new Date().toISOString();
  constructor(readonly handoff:Handoff,factory:Factory,private send:(userId:string,event:string,data:unknown)=>void,private end:(runtime:RoomRuntime)=>Promise<void>){this.simulation=factory(handoff);}
  join(userId:string,socketId:string){const sockets=this.connected.get(userId)??new Set<string>();sockets.add(socketId);this.connected.set(userId,sockets);this.simulation.addPlayer(userId);this.sendSnapshot(userId);}
  leave(userId:string,socketId:string){const sockets=this.connected.get(userId);sockets?.delete(socketId);if(sockets?.size===0){this.connected.delete(userId);this.simulation.removePlayer(userId);}}
  input(userId:string,raw:unknown){if(!raw||typeof raw!=="object"){this.metrics.inputRejected++;return false;}const value=raw as Input;
    if(!Number.isSafeInteger(value.seq)||value.seq<0||value.seq<=(this.lastSeq.get(userId)??-1)){this.metrics.inputRejected++;return false;}
    if(value.angle!==undefined&&(!Number.isFinite(value.angle)||Math.abs(value.angle)>Math.PI*2)){this.metrics.inputRejected++;return false;}
    for(const n of [value.moveX,value.moveY])if(n!==undefined&&(!Number.isFinite(n)||Math.abs(n)>1)){this.metrics.inputRejected++;return false;}
    const now=Date.now(),window=this.inputWindow.get(userId);const next=!window||now-window.since>=1000?{since:now,count:1}:{since:window.since,count:window.count+1};this.inputWindow.set(userId,next);
    if(next.count>45){this.metrics.inputRejected++;return false;}
    this.lastSeq.set(userId,value.seq);this.simulation.input(userId,value);
    if(this.simulation.snapshotRate===0){this.broadcastSnapshots();if(this.simulation.finished()){this.stop();void this.end(this);}}
    return true;
  }
  start(){if(this.tickTimer||this.ending)return;const tickMs=1000/this.simulation.tickRate;let next=performance.now()+tickMs;
    const tick=()=>{if(this.ending)return;const now=performance.now();if(now-next>tickMs){this.metrics.missedTicks+=Math.floor((now-next)/tickMs);next=now;}
      const begin=performance.now();try{this.simulation.tick(tickMs/1000);}catch{this.stop();void this.end(this);return;}
      const duration=performance.now()-begin;this.metrics.ticks++;this.metrics.maxTickMs=Math.max(this.metrics.maxTickMs,duration);this.metrics.sumTickMs+=duration;this.tickSamples.push(duration);if(this.tickSamples.length>300)this.tickSamples.shift();
      if(this.simulation.snapshotRate===0)this.broadcastSnapshots();
      if(this.simulation.finished()||Date.now()-Date.parse(this.startedAt)>=this.handoff.config.durationSeconds*1000){this.stop();void this.end(this);return;}
      next+=tickMs;this.tickTimer=setTimeout(tick,Math.max(0,next-performance.now()));};
    if(this.simulation.tickRate>0)this.tickTimer=setTimeout(tick,tickMs);
    const interval=1000/this.simulation.snapshotRate;
    if(Number.isFinite(interval))this.snapshotTimer=setInterval(()=>this.broadcastSnapshots(),interval);
  }
  tickP95(){if(!this.tickSamples.length)return 0;const sorted=[...this.tickSamples].sort((a,b)=>a-b);return sorted[Math.ceil(sorted.length*.95)-1]??0;}
  private sendSnapshot(id:string){const snap={...(this.simulation.snapshot(id) as object),serverTime:Date.now()};const bytes=Buffer.byteLength(JSON.stringify(snap));this.metrics.snapshotBytes+=bytes;this.metrics.snapshotCount++;this.metrics.maxSnapshotBytes=Math.max(this.metrics.maxSnapshotBytes,bytes);this.send(id,"game:snapshot",snap);}
  private broadcastSnapshots(){for(const id of this.connected.keys())this.sendSnapshot(id);}
  stop(){this.ending=true;clearTimeout(this.tickTimer);clearInterval(this.snapshotTimer);}
}
