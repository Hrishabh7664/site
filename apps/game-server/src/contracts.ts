export type Player = { id:string; username:string; displayName:string; avatarUrl:string; flair:string|null; isHost:boolean };
export type Handoff = { sessionId:string; gameId:string; roomCode:string; hostId:string; connection:{mode:"server_authoritative";serverId:string;socketPath:string}; players:Player[]; config:{map:string;mode:string;maxPlayers:number;durationSeconds:number;clockSeconds?:number} };
export type Input = { seq:number; angle?:number; boost?:boolean; moveX?:number; moveY?:number; tankAction?:'press'|'hold'|'release'; target?:string; from?:string; to?:string; promotion?:string; resign?:boolean; offerDraw?:boolean; acceptDraw?:boolean; declineDraw?:boolean };
export type MatchResult = { sessionId:string; gameId:string; roomCode:string; startedAt:string; endedAt:string; status:"completed"|"interrupted"|"abandoned"; players:Array<{userId:string;score:number;rank:number;winner:boolean}> };
export interface Simulation {
  readonly gameId:string;
  readonly tickRate:number;
  readonly snapshotRate:number;
  addPlayer(id:string):void;
  removePlayer(id:string):void;
  input(id:string,input:Input,socketId?:string):void;
  releaseInput?(id:string,socketId:string):void;
  tick(dt:number):void;
  snapshot(id:string):unknown;
  result():MatchResult["players"];
  finished():boolean;
}
