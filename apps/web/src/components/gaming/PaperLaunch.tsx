import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { ArrowLeft } from "lucide-react";
import { backendBase, tokenKey } from "../../services/api";
import type { Handoff } from "../../services/types";

type PaperPlayer={id:string;index:number;x:number;y:number;alive:boolean;score:number};
type Snapshot={gameId:string;width:number;height:number;full:boolean;chunks:Array<{id:number;cells:Array<[number,number,number]>}>;players:PaperPlayer[];leaderboard:Array<{id:string;score:number}>;rank:number};
type Board={width:number;height:number;owner:Uint8Array;trail:Uint8Array;players:PaperPlayer[];rank:number;leaderboard:Snapshot["leaderboard"]};
const colors=["#55e6e0","#ff7ca8","#faca64","#a58cff","#7ee48c","#ff9b66","#88b7ff","#f779e5"];

export default function PaperLaunch({handoff,userId,onReturn}:{handoff:Handoff;userId:string;onReturn:()=>void}){
  const canvasRef=useRef<HTMLCanvasElement>(null),boardRef=useRef<Board|null>(null),socketRef=useRef<Socket|null>(null),inputRef=useRef({x:0,y:0,seq:0});
  const [status,setStatus]=useState("CONNECTING"),[board,setBoard]=useState<Board|null>(null),[result,setResult]=useState<{players:Array<{userId:string;score:number;rank:number}>}|null>(null),[compact,setCompact]=useState(window.innerWidth<700);
  useEffect(()=>{const resize=()=>setCompact(window.innerWidth<700);window.addEventListener("resize",resize);return()=>window.removeEventListener("resize",resize);},[]);
  useEffect(()=>{const token=localStorage.getItem(tokenKey);if(!token){setStatus("SESSION EXPIRED");return;}
    const socket=io(backendBase||window.location.origin,{path:handoff.connection.socketPath,transports:["websocket"],auth:{token,sessionId:handoff.sessionId},reconnectionAttempts:12});socketRef.current=socket;
    socket.on("connect",()=>setStatus("LIVE SERVER MATCH"));socket.on("disconnect",()=>setStatus("RECONNECTING"));socket.on("connect_error",()=>setStatus("CONNECTION ERROR"));
    socket.on("game:snapshot",(snapshot:Snapshot)=>{if(snapshot?.gameId!=="paperio"||!Array.isArray(snapshot.chunks))return;
      let next=boardRef.current;if(!next||snapshot.full||next.width!==snapshot.width||next.height!==snapshot.height)next={width:snapshot.width,height:snapshot.height,owner:new Uint8Array(snapshot.width*snapshot.height),trail:new Uint8Array(snapshot.width*snapshot.height),players:[],rank:0,leaderboard:[]};
      for(const chunk of snapshot.chunks)for(const [index,owner,trail] of chunk.cells){if(index<0||index>=next.owner.length)continue;next.owner[index]=owner;next.trail[index]=trail;}
      next.players=snapshot.players;next.rank=snapshot.rank;next.leaderboard=snapshot.leaderboard;boardRef.current=next;setBoard({...next});
    });
    socket.on("game:ended",value=>{setResult(value);setStatus("MATCH COMPLETE");});
    const send=window.setInterval(()=>{const input=inputRef.current;if(socket.connected)socket.emit("game:input",{seq:++input.seq,moveX:input.x,moveY:input.y});},100);
    return()=>{window.clearInterval(send);socket.disconnect();socketRef.current=null;};
  },[handoff.sessionId,handoff.connection.socketPath]);
  useEffect(()=>{const down=(event:KeyboardEvent)=>{const vector=keyVector(event.key);if(!vector)return;event.preventDefault();inputRef.current.x=vector[0];inputRef.current.y=vector[1];};window.addEventListener("keydown",down);return()=>window.removeEventListener("keydown",down);},[]);
  useEffect(()=>{const canvas=canvasRef.current;if(!canvas)return;const ctx=canvas.getContext("2d");if(!ctx)return;let frame=0;const resize=()=>{const dpr=Math.min(devicePixelRatio||1,2);canvas.width=Math.round(canvas.clientWidth*dpr);canvas.height=Math.round(canvas.clientHeight*dpr);};const observer=new ResizeObserver(resize);observer.observe(canvas);resize();
    const draw=()=>{frame=requestAnimationFrame(draw);const board=boardRef.current,scale=canvas.width/(board?.width??96),h=canvas.height/(board?.height??64);ctx.fillStyle="#09131d";ctx.fillRect(0,0,canvas.width,canvas.height);if(!board)return;
      for(let y=0;y<board.height;y++)for(let x=0;x<board.width;x++){const index=y*board.width+x,owner=board.owner[index]!,trail=board.trail[index]!;if(!owner&&!trail)continue;ctx.fillStyle=colors[((trail||owner)-1)%colors.length]!;ctx.globalAlpha=trail?0.94:0.36;ctx.fillRect(x*scale,y*h,Math.ceil(scale),Math.ceil(h));}
      ctx.globalAlpha=1;for(const player of board.players){if(!player.alive)continue;ctx.beginPath();ctx.fillStyle=colors[(player.index-1)%colors.length]!;ctx.arc((player.x+.5)*scale,(player.y+.5)*h,Math.max(4,scale*.72),0,Math.PI*2);ctx.fill();if(player.id===userId){ctx.strokeStyle="#fff";ctx.lineWidth=2;ctx.stroke();}}
      ctx.strokeStyle="#ffffff38";ctx.strokeRect(0,0,canvas.width,canvas.height);};draw();return()=>{cancelAnimationFrame(frame);observer.disconnect();};
  },[userId]);
  const me=board?.players.find(player=>player.id===userId),rank=result?.players.find(player=>player.userId===userId)?.rank??board?.rank;
  const turn=(x:number,y:number)=>{inputRef.current.x=x;inputRef.current.y=y;};
  return <main style={{position:"fixed",inset:0,zIndex:1000,background:"#07111b",color:"#f3f8ff",display:"flex",flexDirection:"column",fontFamily:"system-ui,sans-serif",height:"100dvh",overflow:"hidden"}}>
    <header style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:compact?"6px 10px":"8px 16px",gap:8,minHeight:52,flexShrink:0}}><button onClick={onReturn} style={buttonStyle}><ArrowLeft size={16}/> ARCADE</button><strong style={{fontSize:compact?12:16,textAlign:"center"}}>TERRITORY TRAILS</strong><span aria-live="polite" style={{fontSize:compact?10:12,textAlign:"right",maxWidth:compact?88:180}}>{status}</span></header>
    <div style={{flex:1,minHeight:0,display:"flex",flexDirection:compact?"column":"row",gap:compact?8:12,padding:compact?"0 8px 8px":"0 12px 12px"}}><div style={{position:"relative",flex:1,minWidth:0,minHeight:0,border:"1px solid #34788b",borderRadius:12,overflow:"hidden"}}><canvas ref={canvasRef} aria-label="Territory Trails arena" style={{width:"100%",height:"100%",display:"block",touchAction:"none"}}/>{result&&<div style={{position:"absolute",inset:0,background:"#08121de8",display:"grid",placeContent:"center",textAlign:"center"}}><h1>MATCH COMPLETE</h1><p>Rank #{rank} · Score {result.players.find(player=>player.userId===userId)?.score??0}</p><button onClick={onReturn} style={buttonStyle}>RETURN TO ARCADE</button></div>}</div>
      <aside style={{width:compact?"auto":180,display:"flex",flexDirection:compact?"row":"column",justifyContent:compact?"space-between":undefined,gap:12}}><div><small>YOUR TERRITORY</small><h2 style={{margin:"4px 0"}}>{me?.score??0}</h2><small>RANK #{rank??"–"}</small></div>{!compact&&<div><small>LEADERS</small>{board?.leaderboard.map((player,index)=><p key={player.id} style={{margin:"8px 0"}}>{index+1}. {handoff.players.find(p=>p.id===player.id)?.displayName??"Player"} · {player.score}</p>)}</div>}<div style={{marginTop:compact?0:"auto",display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:4}}><span/><button aria-label="Move up" onClick={()=>turn(0,-1)} style={buttonStyle}>↑</button><span/><button aria-label="Move left" onClick={()=>turn(-1,0)} style={buttonStyle}>←</button><button aria-label="Move down" onClick={()=>turn(0,1)} style={buttonStyle}>↓</button><button aria-label="Move right" onClick={()=>turn(1,0)} style={buttonStyle}>→</button></div>{!compact&&<small>Arrow keys or WASD</small>}</aside></div>
  </main>;
}
const buttonStyle:React.CSSProperties={display:"inline-flex",alignItems:"center",justifyContent:"center",gap:6,border:"1px solid #3d8b9e",background:"#123041",color:"#fff",padding:"9px 12px",minWidth:44,minHeight:44,borderRadius:8,cursor:"pointer",touchAction:"manipulation"};
function keyVector(key:string):[number,number]|null{switch(key.toLowerCase()){case"arrowup":case"w":return[0,-1];case"arrowdown":case"s":return[0,1];case"arrowleft":case"a":return[-1,0];case"arrowright":case"d":return[1,0];default:return null;}}
