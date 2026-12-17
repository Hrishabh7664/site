import { io, type Socket } from "socket.io-client";
import { tokenKey } from "./api";
const endpoint=import.meta.env.VITE_PUBLIC_URL||window.location.origin;
let socket:Socket|undefined;
export function connectSocket(){if(!socket){socket=io(endpoint,{auth:{token:localStorage.getItem(tokenKey)},transports:["websocket","polling"],autoConnect:false});}socket.auth={token:localStorage.getItem(tokenKey)};if(!socket.connected)socket.connect();return socket;}
export function disconnectSocket(){socket?.disconnect();socket=undefined;}
