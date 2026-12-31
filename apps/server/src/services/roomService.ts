import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { pool,redis } from "../db/clients.js";
import {setting} from '../platformPolicy.js';
import games from "../registry/games.json" with { type: "json" };
import { recordMatchStart } from "../gameResults.js";
import { BracketError } from '../tournamentBrackets.js';
import { aggregatePresence, type PresenceRoom } from './presence.js';

export type PlayerSummary = { id: string; username: string; displayName: string; avatarUrl: string; flair: string | null };
export type RoomPlayer = PlayerSummary & { isHost: boolean; ready: boolean };
export type TournamentRoom = {id:string;fixtureId:string;playerIds:string[]};
export type Room = { tournament?:TournamentRoom; id: string; code: string; gameId: string; visibility: "public" | "private"; hostId: string; map: string; mode: string; maxPlayers: number; status: "waiting" | "starting"; players: RoomPlayer[]; createdAt: number; sessionId?: string };
export type RoomSummary = { id: string; code: string; gameId: string; visibility: "public" | "private"; hostName: string; map: string; mode: string; playerCount: number; maxPlayers: number; status: string };
export type Handoff = { sessionId: string; gameId: string; roomCode: string; hostId: string; connection: { mode: "server_authoritative"; serverId: string; socketPath: string }; players: Array<PlayerSummary & { isHost: boolean }>; config: { map: string; mode: string; maxPlayers: number; durationSeconds: number; clockSeconds?: number } };
const ttl = 900;
const chessSeconds = (mode:string) => mode === 'rapid' ? 600 : 180;
export const gameList = games;
export async function availableGames(){const found=await pool.query('SELECT game_id,enabled,competitive_enabled FROM game_controls');const controls=new Map(found.rows.map(row=>[row.game_id,row]));const competitive=await setting('competitive_enabled');
 return games.map(game=>{const control=controls.get(game.id);const active=game.status==='active'&&control?.enabled!==false;return {...game,status:active?'active':game.status==='active'?'disabled':'coming_soon',modes:active&&game.id!=='chess'&&competitive&&control?.competitive_enabled?[...game.modes,'ranked']:game.modes};});}
async function playable(gameId:string,mode?:string){const game=games.find(item=>item.id===gameId);if(!game||game.status!=='active')throw Error('GAME_UNAVAILABLE');const found=await pool.query('SELECT enabled,competitive_enabled FROM game_controls WHERE game_id=$1',[gameId]);if(!found.rows[0]?.enabled)throw Error('GAME_UNAVAILABLE');
 if(mode==='ranked'){if(gameId==='chess'||!found.rows[0].competitive_enabled||!(await setting('competitive_enabled')))throw Error('GAME_UNAVAILABLE');}
 else if(mode&&!game.modes.includes(mode))throw Error('INVALID_INPUT');return game;}
const key = (code: string) => `room:${code}`;
export async function getRoom(code: string) { const raw = await redis.get(key(code)); return raw ? JSON.parse(raw) as Room : null; }
export function summary(room: Room): RoomSummary { return { id: room.id, code: room.code, gameId: room.gameId, visibility: room.visibility, hostName: room.players.find(p => p.id === room.hostId)?.displayName ?? "Unknown player", map: room.map, mode: room.mode, playerCount: room.players.length, maxPlayers: room.maxPlayers, status: room.status }; }
export async function listRooms(gameId: string): Promise<RoomSummary[]> { try{await playable(gameId);}catch{return [];}const codes = await redis.smembers(`game:${gameId}:rooms`); const rooms: Room[] = []; for (const code of codes) { const room = await getRoom(code); if (!room || room.visibility !== "public" || room.status !== "waiting" || room.players.length >= room.maxPlayers) { await redis.srem(`game:${gameId}:rooms`, code); if (!room) io?.emit("room:removed", { code, gameId }); continue; } rooms.push(room); } return rooms.sort((a,b) => b.createdAt-a.createdAt).slice(0,10).map(summary); }
export const allowsRoomMap = (game:{id:string;maps:string[]},map:string) => game.maps.includes(map) || game.id==='tankwars' && map==='Random';
const createScript=`
if redis.call('EXISTS',KEYS[1])==1 then return 'CODE_GENERATION_FAILED' end
if redis.call('EXISTS',KEYS[3])==1 then return 'USER_IN_OTHER_ROOM' end
local room=cjson.decode(ARGV[1])
local ttl=tonumber(ARGV[2])
if room.gameId=='tankwars' and room.map=='Random' then
  local maps=cjson.decode(ARGV[3])
  local allowed={}
  for _,map in ipairs(maps) do allowed[map]=true end
  local saved=redis.call('GET',KEYS[6])
  local rotation=saved and cjson.decode(saved) or {remaining={}}
  local remaining={}
  for _,map in ipairs(rotation.remaining) do
    if allowed[map] then table.insert(remaining,map) end
  end
  local choices={}
  if #remaining==0 then remaining=maps end
  for i,map in ipairs(remaining) do
    if map~=rotation.last or #remaining==1 then table.insert(choices,i) end
  end
  local pick=choices[1+tonumber(ARGV[4])%#choices]
  room.map=table.remove(remaining,pick)
  redis.call('SET',KEYS[6],cjson.encode({last=room.map,remaining=remaining}),'EX',86400)
end
local raw=cjson.encode(room)
redis.call('SET',KEYS[1],raw,'EX',ttl)
redis.call('SADD',KEYS[2],room.hostId)
redis.call('EXPIRE',KEYS[2],ttl)
redis.call('SET',KEYS[3],room.code,'EX',ttl)
if room.visibility=='public' then
  redis.call('SADD',KEYS[4],room.code)
  redis.call('EXPIRE',KEYS[4],ttl)
  redis.call('SADD',KEYS[5],room.code)
  redis.call('EXPIRE',KEYS[5],ttl)
end
return raw`;
export async function createRoom(user: PlayerSummary, input: { gameId: string; map: string; mode: string; visibility: "public"|"private"; maxPlayers: number }, keepAssignment=false, tournament?:TournamentRoom): Promise<Room> { const game=await playable(input.gameId,input.mode);if(!allowsRoomMap(game,input.map)||input.maxPlayers<(game.id==='tankwars'?2:1)||input.maxPlayers>game.maxPlayers)throw Error('INVALID_INPUT');if(!keepAssignment)await leaveCurrent(user.id);
 for(let attempt=0;attempt<8;attempt++){const code=await uniqueCode();const room: Room = { id: randomUUID(), code, gameId: input.gameId, visibility: input.visibility, hostId: user.id, map: input.map, mode: input.mode, maxPlayers: input.maxPlayers, tournament, status: "waiting", players: [{ ...user, isHost: true, ready: true }], createdAt: Date.now() };
  const result=await redis.eval(createScript,6,key(code),`${key(code)}:members`,`userRoom:${user.id}`,`game:${room.gameId}:rooms`,`quickmatch:${room.gameId}`,`game:${room.gameId}:map-rotation`,JSON.stringify(room),String(ttl),JSON.stringify(game.maps),String(input.map==='Random'?randomInt(0,2147483647):0));
  if(typeof result==='string'&&result.startsWith('{')){await reconcileWaitingRoom(room.code);return JSON.parse(result) as Room;}if(result==="USER_IN_OTHER_ROOM")throw new Error("USER_IN_OTHER_ROOM");}
 throw new Error("CODE_GENERATION_FAILED");}
async function uniqueCode(): Promise<string> { const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; for (let i=0;i<8;i++) { const code = Array.from(randomBytes(6), n => alphabet[n % alphabet.length]).join(""); if (!(await redis.exists(key(code)))) return code; } throw new Error("CODE_GENERATION_FAILED"); }
export let io: import("socket.io").Server | null = null;
export function setIO(server: import("socket.io").Server) { io = server; }
const joinScript=`local raw=redis.call('GET',KEYS[1]); if not raw then return 'ROOM_NOT_FOUND' end; local room=cjson.decode(raw); if room.status~='waiting' then return 'ROOM_STARTED' end; local player=cjson.decode(ARGV[1]); if room.tournament then local admitted=false; for _,id in ipairs(room.tournament.playerIds) do if player.id==id then admitted=true end end; if not admitted then return 'ROOM_PRIVATE' end end; for _,p in ipairs(room.players) do if p.id==player.id then return raw end end; if #room.players>=room.maxPlayers then return 'ROOM_FULL' end; local current=redis.call('GET',KEYS[3]); if current and current~=room.code then return 'USER_IN_OTHER_ROOM' end; if #room.players==0 then room.hostId=player.id; player.isHost=true; player.ready=true end; table.insert(room.players,player); local next=cjson.encode(room); redis.call('SET',KEYS[1],next,'EX',tonumber(ARGV[2])); redis.call('SADD',KEYS[2],player.id); redis.call('EXPIRE',KEYS[2],tonumber(ARGV[2])); redis.call('SET',KEYS[3],room.code,'EX',tonumber(ARGV[2])); if #room.players>=room.maxPlayers then redis.call('SREM',KEYS[4],room.code); redis.call('SREM',KEYS[5],room.code) end; return next`;
export async function joinRoom(code: string, user: PlayerSummary, keepAssignment=false): Promise<Room> { const normalized=code.toUpperCase(); const room=await getRoom(normalized);if(!room)throw new Error("ROOM_NOT_FOUND");if(room.tournament&&!room.tournament.playerIds.includes(user.id))throw new Error('ROOM_PRIVATE');await playable(room.gameId,room.mode);if(room.players.some(p=>p.id===user.id))return room;if(!keepAssignment)await leaveCurrent(user.id);
 const raw=await redis.eval(joinScript,5,key(normalized),`${key(normalized)}:members`,`userRoom:${user.id}`,`quickmatch:${room.gameId}`,`game:${room.gameId}:rooms`,JSON.stringify({...user,isHost:false,ready:false}),String(ttl)) as string;
 if(["ROOM_NOT_FOUND","ROOM_PRIVATE","ROOM_STARTED","ROOM_FULL","USER_IN_OTHER_ROOM"].includes(raw))throw new Error(raw);
 const joined=JSON.parse(raw) as Room;await reconcileWaitingRoom(joined.code);io?.to(`room:${joined.code}`).emit("room:state",joined);return joined; }
const waitingExpiryKey = 'lobby:empty-deadlines';
const reconcileWaitingScript = `
  local raw=redis.call('GET',KEYS[1])
  if not raw then return redis.call('ZREM',KEYS[3],ARGV[1]) end
  local room=cjson.decode(raw)
  if room.status~='waiting' then return redis.call('ZREM',KEYS[3],ARGV[1]) end
  for _,p in ipairs(room.players) do
    if redis.call('SISMEMBER',KEYS[2],p.id)==1 then return redis.call('ZREM',KEYS[3],ARGV[1]) end
  end
  return redis.call('ZADD',KEYS[3],'NX',tonumber(ARGV[2])+3000,ARGV[1])
`;
async function reconcileWaitingRoom(code: string) {
  await redis.eval(reconcileWaitingScript,3,key(code),'presence:arcade',waitingExpiryKey,code,Date.now());
}
export async function reconcileWaitingPlayer(userId:string){
  const code=await redis.get(`userRoom:${userId}`);
  if(code)await reconcileWaitingRoom(code);
}
export async function recoverWaitingRoomDeadlines(){
  let cursor='0';
  do{
    const [next,keys]=await redis.scan(cursor,'MATCH','room:*','COUNT',100);
    cursor=next;
    for(const roomKey of keys)if(/^room:[A-Z0-9]{6}$/.test(roomKey))await reconcileWaitingRoom(roomKey.slice(5));
  }while(cursor!=='0');
}
const expireWaitingScript = `
  local deadline=redis.call('ZSCORE',KEYS[3],ARGV[1])
  if not deadline or tonumber(deadline)>tonumber(ARGV[2]) then return false end
  local raw=redis.call('GET',KEYS[1])
  redis.call('ZREM',KEYS[3],ARGV[1])
  if not raw then return false end
  local room=cjson.decode(raw)
  if room.status~='waiting' then return false end
  for _,p in ipairs(room.players) do
    if redis.call('SISMEMBER',KEYS[2],p.id)==1 then return false end
  end
  for _,p in ipairs(room.players) do
    local assignment='userRoom:'..p.id
    if redis.call('GET',assignment)==room.code then redis.call('DEL',assignment) end
  end
  redis.call('DEL',KEYS[1],KEYS[4])
  redis.call('SREM','game:'..room.gameId..':rooms',room.code)
  redis.call('SREM','quickmatch:'..room.gameId,room.code)
  return room.gameId
`;
export async function expireEmptyWaitingRooms() {
  const now=Date.now();
  const codes=await redis.zrangebyscore(waitingExpiryKey,'-inf',now,'LIMIT',0,100);
  let closed=false;
  for(const code of codes){
    const gameId=await redis.eval(expireWaitingScript,4,key(code),'presence:arcade',waitingExpiryKey,`${key(code)}:members`,code,now);
    if(typeof gameId!=='string')continue;
    io?.to(`room:${code}`).emit('room:closed',{code,reason:'empty'});
    io?.emit('room:removed',{code,gameId});
    closed=true;
  }
  return closed;
}
const leaveScript=`
  local raw=redis.call('GET',KEYS[1])
  if not raw then return 'MISSING' end
  local room=cjson.decode(raw)
  if room.status~='waiting' then
    for _,p in ipairs(room.players) do if p.id==ARGV[1] then return 'STARTED' end end
    return 'UNCHANGED'
  end
  if ARGV[3]=='disconnected' then
    if redis.call('SISMEMBER','presence:arcade',ARGV[1])==1 then return 'UNCHANGED' end
    local otherOnline=false
    for _,p in ipairs(room.players) do
      if p.id~=ARGV[1] and redis.call('SISMEMBER','presence:arcade',p.id)==1 then otherOnline=true end
    end
    if not otherOnline then return 'UNCHANGED' end
  end
  local kept={}
  local removed=false
  for _,p in ipairs(room.players) do
    if p.id==ARGV[1] then removed=true else table.insert(kept,p) end
  end
  if not removed then return 'UNCHANGED' end
  room.players=kept
  if redis.call('GET',KEYS[3])==room.code then redis.call('DEL',KEYS[3]) end
  redis.call('SREM',KEYS[2],ARGV[1])
  if #kept>0 and room.hostId==ARGV[1] then
    room.hostId=kept[1].id
    for _,p in ipairs(kept) do
      p.isHost=p.id==room.hostId
      if p.isHost then p.ready=true end
    end
  end
  local next=cjson.encode(room)
  if #kept==0 then next=string.gsub(next,'"players":{}','"players":[]',1) end
  redis.call('SET',KEYS[1],next,'EX',tonumber(ARGV[2]))
  if room.visibility=='public' and #kept<room.maxPlayers then
    redis.call('SADD',KEYS[4],room.code)
    redis.call('SADD',KEYS[5],room.code)
  end
  return next
`;
export async function leaveRoom(code:string,userId:string,kind:'explicit'|'disconnected'|'move'='explicit'){
  const room=await getRoom(code.toUpperCase());
  if(!room)return {ok:true};
  const raw=await redis.eval(leaveScript,5,key(room.code),`${key(room.code)}:members`,`userRoom:${userId}`,
    `game:${room.gameId}:rooms`,`quickmatch:${room.gameId}`,userId,String(ttl),kind) as string;
  if(raw==='STARTED'&&kind==='explicit'){
    await redis.publish('guild:game-leave',JSON.stringify({code:room.code,userId}));
  }
  if(raw!=='STARTED'&&raw!=='MISSING')await reconcileWaitingRoom(room.code);
  if(raw.startsWith('{'))io?.to(`room:${room.code}`).emit('room:state',JSON.parse(raw));
  return {ok:true};
}
export async function leaveCurrent(userId:string,kind:'disconnected'|'move'='move'){
  const code=await redis.get(`userRoom:${userId}`);
  if(code)await leaveRoom(code,userId,kind);
}
const closeWaitingRoomScript = `
  local raw = redis.call('GET', KEYS[1])
  if not raw then return 'missing' end
  local room = cjson.decode(raw)
  if room.status ~= 'waiting' then return 'active' end
  for _, player in ipairs(room.players) do
    local assignment = 'userRoom:' .. player.id
    if redis.call('GET', assignment) == room.code then redis.call('DEL', assignment) end
  end
  redis.call('DEL', KEYS[1], KEYS[2])
  redis.call('ZREM', 'lobby:empty-deadlines', room.code)
  redis.call('SREM', 'game:' .. room.gameId .. ':rooms', room.code)
  redis.call('SREM', 'quickmatch:' .. room.gameId, room.code)
  return room.gameId
`;
export async function closeWaitingRoom(code: string) {
  const result = await redis.eval(closeWaitingRoomScript, 2, key(code), `${key(code)}:members`) as string;
  if (result === 'missing' || result === 'active') return {status:result};
  io?.to(`room:${code}`).emit('room:closed', {code,reason:'moderation'});
  io?.emit('room:removed', {code,gameId:result});
  return {status:'closed' as const,gameId:result};
}
const readyScript=`local raw=redis.call('GET',KEYS[1]); if not raw then return 'ROOM_NOT_FOUND' end; local room=cjson.decode(raw); if room.status~='waiting' then return 'ROOM_STARTED' end; for _,p in ipairs(room.players) do if p.id==ARGV[1] then if p.isHost then return 'HOST_ALWAYS_READY' end; p.ready=not p.ready; local next=cjson.encode(room); redis.call('SET',KEYS[1],next,'EX',tonumber(ARGV[2])); return next end end; return 'NOT_IN_ROOM'`;
export async function setReady(code: string,userId: string) {const raw=await redis.eval(readyScript,1,key(code.toUpperCase()),userId,String(ttl)) as string;if(["ROOM_NOT_FOUND","ROOM_STARTED","HOST_ALWAYS_READY","NOT_IN_ROOM"].includes(raw))throw new Error(raw);const room=JSON.parse(raw) as Room;io?.to(`room:${room.code}`).emit("room:state",room);return room;}
const reserveScript=`local raw=redis.call('GET',KEYS[1]); if not raw then return 0 end; local instance=cjson.decode(raw); if instance.draining or not instance.bootId then return 0 end; local now=tonumber(ARGV[2]); redis.call('ZREMRANGEBYSCORE',KEYS[2],'-inf',now); if redis.call('ZCARD',KEYS[2])>=tonumber(instance.capacity) then return 0 end; if redis.call('EXISTS',KEYS[3])==1 then return 0 end; redis.call('ZADD',KEYS[2],now+tonumber(ARGV[3])*1000,ARGV[1]); redis.call('EXPIRE',KEYS[2],tonumber(ARGV[3])); redis.call('SET',KEYS[3],instance.id..':'..instance.bootId,'EX',tonumber(ARGV[3])); return instance.bootId`;
async function availableGameServers(){const allowed=new Set((process.env.GAME_PUBLIC_SERVER_IDS??"local-1,local-2").split(",").map(value=>value.trim()));let cursor="0";const candidates:Array<{id:string;load:number;capacity:number}>=[];
 do{const [next,keys]=await redis.scan(cursor,"MATCH","gameserver:instance:*","COUNT",100);cursor=next;for(const item of keys){const id=item.slice("gameserver:instance:".length);if(!allowed.has(id)||id.includes(":"))continue;const raw=await redis.get(item);if(!raw)continue;try{const instance=JSON.parse(raw) as {capacity:number;draining:boolean};if(instance.draining||!Number.isInteger(instance.capacity)||instance.capacity<1)continue;const load=await redis.zcard(`${item}:rooms`);if(load<instance.capacity)candidates.push({id,load,capacity:instance.capacity});}catch{}}}while(cursor!=="0");return candidates.sort((a,b)=>a.load/a.capacity-b.load/b.capacity);}
export async function reserveGameServer(sessionId:string,lifetime:number){for(const candidate of await availableGameServers()){const reserved=await redis.eval(reserveScript,3,`gameserver:instance:${candidate.id}`,`gameserver:instance:${candidate.id}:rooms`,`game:session:${sessionId}:owner`,sessionId,String(Date.now()),String(lifetime));if(typeof reserved==="string"&&reserved)return candidate.id;}throw new Error("GAME_SERVER_UNAVAILABLE");}
const startScript=`local raw=redis.call('GET',KEYS[1]); if not raw then return 'ROOM_NOT_FOUND' end; local room=cjson.decode(raw); if room.hostId~=ARGV[1] then return 'HOST_ONLY' end; if room.status~='waiting' then return 'ROOM_STARTED' end; if ARGV[5]~='' then local roster=cjson.decode(ARGV[5]); if room.visibility~='private' or #room.players~=#roster then return 'TOURNAMENT_ROSTER_MISMATCH' end; local expected={}; for _,id in ipairs(roster) do expected[id]=true end; for _,p in ipairs(room.players) do if not expected[p.id] then return 'TOURNAMENT_ROSTER_MISMATCH' end end end; if #room.players==0 or (room.gameId=='chess' and #room.players~=2) or (room.gameId=='tankwars' and (#room.players<2 or #room.players>tonumber(ARGV[4]))) then return 'PLAYERS_NOT_READY' end; for _,p in ipairs(room.players) do if not p.ready then return 'PLAYERS_NOT_READY' end end; room.status='starting'; room.sessionId=ARGV[3]; local next=cjson.encode(room); redis.call('SET',KEYS[1],next,'EX',tonumber(ARGV[2])); redis.call('EXPIRE',KEYS[2],tonumber(ARGV[2])); redis.call('SREM',KEYS[3],room.code); redis.call('SREM',KEYS[4],room.code); return next`;
export async function startRoom(code:string,userId:string):Promise<Handoff> { const room=await getRoom(code.toUpperCase()); if(!room) throw new Error("ROOM_NOT_FOUND"); await playable(room.gameId,room.mode); if(room.hostId!==userId) throw new Error("HOST_ONLY"); if(room.status!=="waiting") throw new Error("ROOM_STARTED"); if(room.players.length<1 || (room.players.length>1 && room.players.some(p=>!p.ready))) throw new Error("PLAYERS_NOT_READY"); const game=games.find(g=>g.id===room.gameId)!; if(game.id==="chess"&&room.players.length!==2 || game.id==="tankwars"&&(room.players.length<2||room.players.length>game.maxPlayers))throw new Error("PLAYERS_NOT_READY");
 const tournament=room.tournament;
 if(tournament&&(room.visibility!=='private'||room.players.length!==tournament.playerIds.length||room.players.some(player=>!tournament.playerIds.includes(player.id))))throw new BracketError(409,'TOURNAMENT_ROSTER_MISMATCH');
 const clockSeconds=game.id==="chess"?chessSeconds(room.mode):undefined;
 const durationSeconds=clockSeconds?2*clockSeconds+10:game.durationSeconds;
 const sessionId=randomUUID(),lifetime=durationSeconds+120,serverId=await reserveGameServer(sessionId,lifetime);
 const handoff:Handoff={sessionId,gameId:room.gameId,roomCode:room.code,hostId:room.hostId,connection:{mode:"server_authoritative",serverId,socketPath:`/game/${serverId}/socket.io`},players:room.players.map(({ready,...p})=>p),config:{map:room.map,mode:room.mode,maxPlayers:room.maxPlayers,durationSeconds,...(clockSeconds?{clockSeconds}:{})}};
 const started=await redis.eval(startScript,4,key(room.code),`${key(room.code)}:members`,`game:${room.gameId}:rooms`,`quickmatch:${room.gameId}`,userId,String(lifetime),sessionId,String(game.maxPlayers),tournament?JSON.stringify(tournament.playerIds):'') as string;
 if(["ROOM_NOT_FOUND","HOST_ONLY","ROOM_STARTED","PLAYERS_NOT_READY","TOURNAMENT_ROSTER_MISMATCH"].includes(started)){await redis.multi().del(`game:session:${sessionId}:owner`).zrem(`gameserver:instance:${serverId}:rooms`,sessionId).exec();if(started==='TOURNAMENT_ROSTER_MISMATCH')throw new BracketError(409,started);throw new Error(started);}
 const latest=JSON.parse(started) as Room;handoff.players=latest.players.map(({ready,...p})=>p);
 try{await recordMatchStart(handoff,undefined,tournament?{id:tournament.id,fixtureId:tournament.fixtureId,hostId:userId}:undefined);await redis.set(`game:handoff:${sessionId}`,JSON.stringify(handoff),"EX",lifetime);}catch(error){await redis.multi().del(`game:session:${sessionId}:owner`,`game:handoff:${sessionId}`,key(room.code),`${key(room.code)}:members`).zrem(`gameserver:instance:${serverId}:rooms`,sessionId).exec();io?.to(`room:${room.code}`).emit("room:closed",{code:room.code,reason:"start_failed"});throw error;}
 io?.to(`room:${room.code}`).emit("room:state",latest);
 const recipients=tournament||game.id==="chess"||game.id==="tankwars"?handoff.players.map(player=>`user:${player.id}`):`room:${room.code}`;
 io?.to(recipients).emit("match:starting",handoff);
 return handoff;
}
export async function quickMatch(user:PlayerSummary,gameId:string,mode?:string) { const chessMode=gameId==="chess"?(mode??"blitz"):undefined;await playable(gameId,chessMode);const codes=await redis.smembers(`quickmatch:${gameId}`); const candidates:Room[]=[]; for(const c of codes){const r=await getRoom(c); if(r&&r.status==="waiting"&&r.players.length<r.maxPlayers){if(!chessMode||r.mode===chessMode)candidates.push(r);} else await redis.srem(`quickmatch:${gameId}`,c);} candidates.sort((a,b)=>a.createdAt-b.createdAt); for(const candidate of candidates){try{const room=await joinRoom(candidate.code,user);return {room:summary(room),joined:room};}catch(error){if(!["ROOM_FULL","ROOM_STARTED","ROOM_NOT_FOUND"].includes((error as Error).message))throw error;}} const game=games.find(g=>g.id===gameId); if(!game||game.status!=="active")throw new Error("GAME_UNAVAILABLE"); const room=await createRoom(user,{gameId,map:gameId==="tankwars"?"Random":game.maps[0]??"Default",mode:chessMode??game.modes[0]??"standard",visibility:"public",maxPlayers:game.maxPlayers}); return {room:summary(room),joined:room}; }
export async function presenceSnapshot() {
 const [online,arcade]=await Promise.all([redis.smembers('presence:users'),redis.smembers('presence:arcade')]);
 const waiting:PresenceRoom[]=[],matches:PresenceRoom[]=[],seenRooms=new Set<string>(),seenServers=new Set<string>();
 let cursor='0';do{const [next,keys]=await redis.scan(cursor,'MATCH','room:*','COUNT',100);cursor=next;
   for(const key of keys){if(!/^room:[A-Z0-9]{6}$/.test(key)||seenRooms.has(key))continue;seenRooms.add(key);const raw=await redis.get(key);if(!raw)continue;
     try{const room=JSON.parse(raw) as Room;if(room.status==='waiting')waiting.push({gameId:room.gameId,userIds:room.players.map(player=>player.id)});}catch{}}
 }while(cursor!=='0');
 cursor='0';do{const [next,keys]=await redis.scan(cursor,'MATCH','game:presence:*','COUNT',50);cursor=next;
   for(const key of keys){if(seenServers.has(key))continue;seenServers.add(key);const serverId=key.slice('game:presence:'.length);const [raw,instanceRaw]=await Promise.all([redis.get(key),redis.get(`gameserver:instance:${serverId}`)]);
     if(!raw||!instanceRaw)continue;try{const presence=JSON.parse(raw) as {bootId:string;rooms:PresenceRoom[]};const instance=JSON.parse(instanceRaw) as {bootId:string};
       if(presence.bootId===instance.bootId&&Array.isArray(presence.rooms))for(const room of presence.rooms)if(typeof room.gameId==='string'&&Array.isArray(room.userIds))matches.push(room);
     }catch{}}
 }while(cursor!=='0');
 return aggregatePresence(online,arcade,waiting,matches);
}
