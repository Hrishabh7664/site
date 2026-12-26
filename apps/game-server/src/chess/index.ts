import { Chess, type Square } from "chess.js";
import type { Handoff, Input, Simulation } from "../contracts.js";

type Outcome="playing"|"white"|"black"|"draw";
export class ChessSimulation implements Simulation {
  readonly gameId="chess";readonly tickRate=1;readonly snapshotRate=0;
  readonly chess=new Chess();
  private outcome:Outcome="playing";
  private reason="";
  private lastClockAt=Date.now();
  private readonly remaining:{w:number;b:number};
  private offeredBy:string|null=null;
  constructor(private readonly handoff:Handoff){if(handoff.players.length!==2)throw new Error("CHESS_REQUIRES_TWO_PLAYERS");const seconds=handoff.config.mode==="rapid"?600:300;this.remaining={w:seconds,b:seconds};}
  addPlayer(_id:string){}
  removePlayer(_id:string){}
  private color(id:string){if(id===this.handoff.players[0]?.id)return"w";if(id===this.handoff.players[1]?.id)return"b";return null;}
  private clock(){if(this.outcome!=="playing")return;const now=Date.now(),color=this.chess.turn(),elapsed=Math.max(0,(now-this.lastClockAt)/1000);this.remaining[color]=Math.max(0,this.remaining[color]-elapsed);this.lastClockAt=now;
    if(this.remaining[color]<=0){this.outcome=color==="w"?"black":"white";this.reason="clock";}}
  input(id:string,input:Input){const color=this.color(id);if(!color||this.outcome!=="playing")return;this.clock();if(this.outcome!=="playing")return;
    if(input.resign===true){this.outcome=color==="w"?"black":"white";this.reason="resignation";return;}
    if(input.offerDraw===true){this.offeredBy=id;return;}
    if(input.acceptDraw===true&&this.offeredBy&&this.offeredBy!==id){this.outcome="draw";this.reason="agreement";return;}
    if(color!==this.chess.turn()||typeof input.from!=="string"||typeof input.to!=="string"||!/^[a-h][1-8]$/.test(input.from)||!/^[a-h][1-8]$/.test(input.to))return;
    const promotion=/^[qrbn]$/.test(input.promotion??"q")?input.promotion:"q";
    try{this.chess.move({from:input.from as Square,to:input.to as Square,promotion});}catch{return;}
    this.offeredBy=null;
    if(this.chess.isCheckmate()){this.outcome=color==="w"?"white":"black";this.reason="checkmate";}
    else if(this.chess.isGameOver()){this.outcome="draw";this.reason=this.chess.isStalemate()?"stalemate":this.chess.isThreefoldRepetition()?"repetition":this.chess.isInsufficientMaterial()?"insufficient material":this.chess.isDrawByFiftyMoves()?"fifty moves":"draw";}
  }
  tick(_dt:number){this.clock();}
  snapshot(_id:string){return{gameId:this.gameId,fen:this.chess.fen(),turn:this.chess.turn(),check:this.chess.isCheck(),moves:this.chess.history(),whiteId:this.handoff.players[0]!.id,blackId:this.handoff.players[1]!.id,whiteSeconds:Math.ceil(this.remaining.w),blackSeconds:Math.ceil(this.remaining.b),outcome:this.outcome,reason:this.reason,drawOfferedBy:this.offeredBy};}
  result(){const white=this.handoff.players[0]!,black=this.handoff.players[1]!;return [{userId:white.id,score:this.outcome==="white"?1:this.outcome==="draw"?.5:0,rank:this.outcome==="black"?2:1,winner:this.outcome==="white"},{userId:black.id,score:this.outcome==="black"?1:this.outcome==="draw"?.5:0,rank:this.outcome==="white"?2:1,winner:this.outcome==="black"}];}
  finished(){return this.outcome!=="playing";}
}
