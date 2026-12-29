import { create } from "zustand";
import { api, presenceApi, refreshSession, tokenKey, type SessionUser } from "./api";
import { connectSocket, disconnectSocket } from "./socket";
import type { Game, Handoff, Room, RoomSummary } from "./types";

type User=SessionUser & {displayName:string};
type Presence={totalOnline:number;arcadeOnline:number;activePlayers:number;activeRooms:number;onlineByGame:Record<string,number>;activeMatches:number};
type LobbyState={
  user:User|null;games:Game[];rooms:Record<string,RoomSummary[]>;presence:Presence|null;room:Room|null;handoff:Handoff|null;notice:string;
  initialize:()=>Promise<void>;login:(email:string,password:string)=>Promise<void>;completeProfile:(name:string,visibleName:string)=>Promise<void>;logout:()=>void;refreshRooms:()=>Promise<void>;enterRoom:(room:Room)=>void;createRoom:(input:unknown)=>Promise<void>;joinRoom:(code:string)=>Promise<void>;quickMatch:(gameId:string,mode?:string)=>Promise<void>;leaveRoom:()=>Promise<void>;returnToLobby:()=>Promise<void>;toggleReady:()=>Promise<void>;startMatch:()=>Promise<void>;clearNotice:()=>void;
};
const emptyPresence=null;
let boundSocketId:string|undefined;
const player=(user:SessionUser):User=>({...user,displayName:user.visibleName??""});
function bindSocket(userId:string){const socket=connectSocket();if(boundSocketId===userId)return;boundSocketId=userId;void presenceApi().then(presence=>useLobbyStore.setState({presence})).catch(()=>{});socket.removeAllListeners("presence:update");socket.removeAllListeners("disconnect");socket.removeAllListeners("room:created");socket.removeAllListeners("room:removed");socket.removeAllListeners("room:state");socket.removeAllListeners("room:closed");socket.removeAllListeners("match:starting");socket.on("presence:update",presence=>useLobbyStore.setState({presence}));socket.on("disconnect",()=>useLobbyStore.setState({presence:null}));socket.on("room:created",({room}:{room:RoomSummary})=>useLobbyStore.setState(s=>({rooms:{...s.rooms,[room.gameId]:[room,...(s.rooms[room.gameId]??[]).filter(r=>r.code!==room.code)].slice(0,10)}})));socket.on("room:removed",({code,gameId}:{code:string;gameId:string})=>useLobbyStore.setState(s=>({rooms:{...s.rooms,[gameId]:(s.rooms[gameId]??[]).filter(r=>r.code!==code)}})));socket.on("room:state",room=>useLobbyStore.setState(s=>({room:s.room?.code===room.code?room:s.room,rooms:{...s.rooms,[room.gameId]:(s.rooms[room.gameId]??[]).map(r=>r.code===room.code?{...r,playerCount:room.players.length,status:room.status}:r).filter(r=>r.status==="waiting"&&r.playerCount<r.maxPlayers)}})));socket.on("room:closed",({code}:{code:string})=>{if(useLobbyStore.getState().room?.code===code)useLobbyStore.setState({room:null,notice:"ROOM CLOSED"});});socket.on("match:starting",handoff=>useLobbyStore.setState({handoff,room:null}));socket.on("connect",async()=>{void presenceApi().then(presence=>useLobbyStore.setState({presence})).catch(()=>{});const room=useLobbyStore.getState().room;if(room){try{const latest=await api.room(room.code);useLobbyStore.setState({room:latest});socket.emit("room:subscribe",{code:latest.code});}catch{useLobbyStore.setState({room:null,notice:"ROOM CLOSED"});}}});}
async function fetchRooms(games:Game[]){const pairs=await Promise.all(games.map(async g=>[g.id,(await api.rooms(g.id)).rooms] as const));useLobbyStore.setState({rooms:Object.fromEntries(pairs)});}
export const useLobbyStore=create<LobbyState>((set,get)=>({
  user:null,games:[],rooms:{},presence:emptyPresence,room:null,handoff:null,notice:"",
  initialize:async()=>{try{const games=await api.games();set({games});let user:SessionUser|null=null;try{if(localStorage.getItem(tokenKey))user=await api.me();else user=await refreshSession();}catch{user=await refreshSession();}if(!user){localStorage.removeItem(tokenKey);window.location.replace("/");return;}set({user:player(user)});if(user.name&&user.visibleName){bindSocket(user.id);const {handoff}=await api.currentChess().catch(()=>({handoff:null}));if(handoff)set({handoff,room:null});await fetchRooms(games);}}catch(e){set({notice:(e as Error).message});}},
  login:async(email,password)=>{const result=await api.login(email,password);localStorage.setItem(tokenKey,result.token);set({user:player(result.user)});if(result.user.name&&result.user.visibleName){bindSocket(result.user.id);await get().refreshRooms();}},
  completeProfile:async(name,visibleName)=>{const user=await api.updateProfile(name,visibleName);set({user:player(user)});bindSocket(user.id);await get().refreshRooms();},
  logout:()=>{void api.logout().catch(()=>{});disconnectSocket();boundSocketId=undefined;localStorage.removeItem(tokenKey);set({user:null,room:null,handoff:null,presence:emptyPresence});},  refreshRooms:async()=>{const {games}=get();if(games.length)await fetchRooms(games);},
  enterRoom:room=>{set({room,handoff:null});connectSocket().emit("room:subscribe",{code:room.code});},
  createRoom:async input=>{const room=await api.create(input);get().enterRoom(room);},
  joinRoom:async code=>{get().enterRoom(await api.join(code));},
  quickMatch:async (gameId,mode)=>{const result=await api.quick(gameId,mode);get().enterRoom(result.joined);await get().refreshRooms();},
  leaveRoom:async()=>{const {room}=get();if(room){await api.leave(room.code);connectSocket().emit("room:unsubscribe",{code:room.code});}set({room:null});await get().refreshRooms();},
  returnToLobby:async()=>{const code=get().handoff?.roomCode;if(code)await api.leave(code);set({handoff:null});await get().refreshRooms();},
  toggleReady:async()=>{const {room}=get();if(room)set({room:await api.ready(room.code)});},
  startMatch:async()=>{const {room}=get();if(room)set({handoff:await api.start(room.code),room:null});},
  clearNotice:()=>set({notice:""})
}));
