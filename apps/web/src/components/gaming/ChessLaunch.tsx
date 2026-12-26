import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { ArrowLeft, Flag } from "lucide-react";
import { backendBase, tokenKey } from "../../services/api";
import type { Handoff } from "../../services/types";

type Snapshot={gameId:string;fen:string;turn:"w"|"b";check:boolean;moves:string[];whiteId:string;blackId:string;whiteSeconds:number;blackSeconds:number;outcome:"playing"|"white"|"black"|"draw";reason:string;drawOfferedBy:string|null};
const glyph:Record<string,string>={K:"♔",Q:"♕",R:"♖",B:"♗",N:"♘",P:"♙",k:"♚",q:"♛",r:"♜",b:"♝",n:"♞",p:"♟"};
const format=(seconds:number)=>`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,"0")}`;
function parseFen(fen:string){return fen.split(" ")[0]!.split("/").map(row=>[...row].flatMap(value=>/\d/.test(value)?Array(Number(value)).fill(""):[value] as string[]));}

export default function ChessLaunch({handoff,userId,onReturn}:{handoff:Handoff;userId:string;onReturn:()=>void}){
  const socketRef=useRef<Socket|null>(null),seq=useRef(0),[snapshot,setSnapshot]=useState<Snapshot|null>(null),[selected,setSelected]=useState<string|null>(null),[promotion,setPromotion]=useState("q"),[status,setStatus]=useState("CONNECTING");
  const color=handoff.players[0]?.id===userId?"w":"b";
  useEffect(()=>{const token=localStorage.getItem(tokenKey);if(!token){setStatus("SESSION EXPIRED");return;}const socket=io(backendBase||window.location.origin,{path:handoff.connection.socketPath,transports:["websocket"],auth:{token,sessionId:handoff.sessionId},reconnectionAttempts:12});socketRef.current=socket;
    socket.on("connect",()=>setStatus("LIVE SERVER MATCH"));socket.on("disconnect",()=>setStatus("RECONNECTING"));socket.on("connect_error",()=>setStatus("CONNECTION ERROR"));socket.on("game:snapshot",(value:Snapshot)=>{if(value?.gameId==="chess")setSnapshot(value);});socket.on("game:ended",()=>setStatus("MATCH COMPLETE"));return()=>{socket.disconnect();socketRef.current=null;};
  },[handoff.sessionId,handoff.connection.socketPath]);
  const send=(value:Record<string,unknown>)=>socketRef.current?.emit("game:input",{seq:++seq.current,...value});
  const choose=(square:string,piece:string)=>{if(!snapshot||snapshot.outcome!=="playing"||snapshot.turn!==color)return;
    if(selected){if(selected!==square)send({from:selected,to:square,promotion});setSelected(null);return;}
    if(piece&&(color==="w"?piece===piece.toUpperCase():piece===piece.toLowerCase()))setSelected(square);
  };
  const rows=parseFen(snapshot?.fen??"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR"),ranks=color==="w"?[8,7,6,5,4,3,2,1]:[1,2,3,4,5,6,7,8],files=color==="w"?["a","b","c","d","e","f","g","h"]:["h","g","f","e","d","c","b","a"];
  const white=handoff.players[0],black=handoff.players[1],winner=snapshot?.outcome==="white"?white:snapshot?.outcome==="black"?black:null;
  return <main style={{position:"fixed",inset:0,zIndex:1000,background:"#101624",color:"#f6f2e8",overflow:"auto",fontFamily:"system-ui,sans-serif"}}>
    <header style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"14px 20px"}}><button onClick={onReturn} style={action}><ArrowLeft size={16}/> ARCADE</button><strong>CAMPUS CHESS</strong><span>{status}</span></header>
    <div style={{display:"flex",flexWrap:"wrap",justifyContent:"center",gap:24,padding:"12px 20px"}}><section style={{width:"min(90vw,560px)"}}><div style={playerBar}><span>{color==="w"?black?.displayName:white?.displayName}</span><strong>{format(color==="w"?snapshot?.blackSeconds??300:snapshot?.whiteSeconds??300)}</strong></div>
      <div role="grid" aria-label="Chess board" style={{display:"grid",gridTemplateColumns:"repeat(8,1fr)",aspectRatio:"1",border:"4px solid #b38d63",borderRadius:8,overflow:"hidden"}}>{ranks.flatMap((rank,ri)=>files.map((file,fi)=>{const square=`${file}${rank}`,piece=rows[8-rank]?.[file.charCodeAt(0)-97]??"",light=(ri+fi)%2===0;return <button role="gridcell" aria-label={`${square} ${piece||"empty"}`} key={square} onClick={()=>choose(square,piece)} style={{border:selected===square?"3px solid #fbd262":"none",background:selected===square?"#e5b94a":light?"#f0dfbb":"#82929b",color:piece===piece.toUpperCase()?"#fff":"#152331",textShadow:piece===piece.toUpperCase()?"0 2px 2px #26343f":"0 1px 2px #fff",fontSize:"clamp(24px,7vw,54px)",cursor:"pointer",padding:0}}>{glyph[piece]??""}</button>}))}</div>
      <div style={playerBar}><span>{color==="w"?white?.displayName:black?.displayName}</span><strong>{format(color==="w"?snapshot?.whiteSeconds??300:snapshot?.blackSeconds??300)}</strong></div></section>
      <aside style={{width:"min(90vw,250px)",display:"flex",flexDirection:"column",gap:14}}><div><small>TURN</small><h2>{snapshot?.turn==="w"?white?.displayName:black?.displayName}</h2>{snapshot?.check&&<strong style={{color:"#ff9b77"}}>CHECK</strong>}</div><div><label>PAWN PROMOTION <select value={promotion} onChange={event=>setPromotion(event.target.value)}><option value="q">Queen</option><option value="r">Rook</option><option value="b">Bishop</option><option value="n">Knight</option></select></label></div>
        <div style={{maxHeight:180,overflow:"auto"}}><small>MOVES</small><p>{snapshot?.moves.join(" · ")||"Opening position"}</p></div>
        {snapshot?.outcome==="playing"?<><button style={action} onClick={()=>send({offerDraw:true})}>OFFER DRAW</button>{snapshot.drawOfferedBy&&snapshot.drawOfferedBy!==userId&&<button style={action} onClick={()=>send({acceptDraw:true})}>ACCEPT DRAW</button>}<button style={action} onClick={()=>send({resign:true})}><Flag size={15}/> RESIGN</button></>:<div aria-live="polite"><h2>{winner?`${winner.displayName} wins`:"Draw"}</h2><p>{snapshot?.reason}</p><button style={action} onClick={onReturn}>RETURN TO ARCADE</button></div>}
      </aside></div>
  </main>;
}
const action:React.CSSProperties={display:"inline-flex",alignItems:"center",justifyContent:"center",gap:8,padding:"9px 14px",border:"1px solid #b38d63",borderRadius:8,background:"#243446",color:"#fff",cursor:"pointer"};
const playerBar:React.CSSProperties={display:"flex",justifyContent:"space-between",padding:"10px 4px",fontWeight:700};
