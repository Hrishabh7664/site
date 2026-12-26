import { io, type Socket } from "socket.io-client";
import { backendUrl } from "./api";
import type { GameState, Handoff, PlayerInput } from "../game/model";

export class ServerSession {
  private socket?:Socket;
  private seq=0;
  private state?:GameState;
  constructor(private handoff:Handoff,private token:string,private onState:(state:GameState)=>void,private onStatus:(status:string)=>void){}
  start(){this.onStatus("CONNECTING TO ARENA");this.socket=io(backendUrl,{path:this.handoff.connection.socketPath,auth:{token:this.token,sessionId:this.handoff.sessionId},transports:["websocket"],reconnection:true,reconnectionAttempts:12,reconnectionDelay:500});
    this.socket.on("connect",()=>this.onStatus("SERVER AUTHORITATIVE"));
    this.socket.on("connect_error",()=>this.onStatus("ARENA CONNECTION ERROR"));
    this.socket.on("disconnect",()=>this.onStatus("RECONNECTING TO ARENA"));
    this.socket.on("game:snapshot",(snapshot:Omit<GameState,"snakes">&{snakes:[string,string,string,number[],number,number,number,number,number][];fullFood?:boolean;removedFoodIds?:string[]})=>{if(!snapshot||typeof snapshot.tick!=="number"||!Array.isArray(snapshot.snakes)||!Array.isArray(snapshot.food))return;
      const food=snapshot.fullFood||!this.state?snapshot.food:[...this.state.food.filter(f=>!snapshot.removedFoodIds?.includes(f.id)&&!snapshot.food.some(next=>next.id===f.id)),...snapshot.food];
      const snakes=snapshot.snakes.map(([id,displayName,color,points,angle,score,alive,boosting,energy])=>({id,username:displayName,displayName,color,body:Array.from({length:Math.floor(points.length/2)},(_,index)=>({x:points[index*2]!,y:points[index*2+1]!})),angle,score,alive:alive===1,boosting:boosting===1,energy}));
      this.state={...snapshot,snakes,food};this.onState(this.state);
    });
    this.socket.on("game:ended",()=>this.onStatus("MATCH COMPLETE"));
  }
  setInput(input:PlayerInput){if(!this.socket?.connected)return;this.socket.emit("game:input",{seq:++this.seq,angle:input.angle,boost:input.boost});}
  dispose(){this.socket?.disconnect();this.socket=undefined;}
}
