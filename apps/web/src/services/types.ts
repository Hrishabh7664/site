export type Game = {id:string;name:string;icon:string;status:"active"|"coming_soon"|"disabled";type:string;maxPlayers:number;maps:string[];modes:string[];durationSeconds:number};
export type Player = {id:string;username:string;displayName:string;avatarUrl:string;flair:string|null;isHost:boolean;ready:boolean};
export type Room = {id:string;code:string;gameId:string;visibility:"public"|"private";hostId:string;map:string;mode:string;maxPlayers:number;status:"waiting"|"starting";players:Player[];createdAt:number};
export type RoomSummary = {id:string;code:string;gameId:string;visibility:"public"|"private";hostName:string;map:string;mode:string;playerCount:number;maxPlayers:number;status:string};
export type Handoff = {sessionId:string;gameId:string;roomCode:string;hostId:string;connection:{mode:"server_authoritative";serverId:string;socketPath:string};players:Array<Omit<Player,"ready">>;config:{map:string;mode:string;maxPlayers:number;durationSeconds:number}};
export type MatchHistoryItem={id:string;gameId:string;map:string;mode:string;status:"started"|"completed"|"interrupted"|"abandoned";startedAt:string;endedAt:string|null;score:number;rank:number|null;winner:boolean};
