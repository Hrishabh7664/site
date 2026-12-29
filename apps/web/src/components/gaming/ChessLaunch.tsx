import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import { createPortal } from 'react-dom';
import { ArrowLeft, ChevronsLeft, ChevronLeft, ChevronRight, ChevronsRight, Flag, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { api, backendBase, tokenKey } from '../../services/api';
import type { Handoff } from '../../services/types';
import FlairBadge from '../profile/FlairBadge';
import { ChessBoard, ChessPiece, fenPieces, pieceNames, type Color, type PieceKind } from './ChessBoard';
import { chessTimeLabel } from './chessTime';
import './chess.css';

type LegalMove = { from:string; to:string; captured?:PieceKind; promotion?:PieceKind };
type Move = LegalMove & { before:string; after:string; san:string; color:Color; piece:PieceKind };
type Snapshot = {
  gameId:string; fen:string; turn:Color; check:boolean; history:Move[]; legalMoves:LegalMove[];
  whiteMs:number; blackMs:number; clockRunning:boolean; elapsedMs:number; initialSeconds:number;
  connected:[boolean,boolean]; outcome:'playing'|'white'|'black'|'draw'; reason:string; drawOfferedBy:string|null;
};
type Props = { handoff:Handoff; userId:string; onReturn:()=>void; onRematch:(next:Handoff)=>void; onFind:()=>Promise<void> };
const opening = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
const reasons: Record<string,string> = {
  checkmate:'Checkmate', stalemate:'Stalemate', clock:'Time expired', agreement:'Draw by agreement',
  resignation:'Resignation', timeout_insufficient_material:'Time expired with no mating material',
  insufficient_material:'Insufficient mating material', repetition:'Threefold repetition', fifty_moves:'Fifty-move rule'
};
const values: Record<PieceKind,number> = {p:1,n:3,b:3,r:5,q:9,k:0};
const time=(ms:number)=>{
  const seconds=Math.ceil(Math.max(0,ms)/1000);
  return ms<10000?`0:${String(Math.floor(Math.max(0,ms)/1000)).padStart(2,'0')}.${Math.floor(Math.max(0,ms)%1000/100)}`
    : `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
};
const nameColor = (color:Color) => color==='w'?'White':'Black';
const opposite = (color:Color):Color => color==='w'?'b':'w';

function ChessDialog({label,onCancel,children}:{label:string;onCancel?:()=>void;children:ReactNode}) {
  const ref=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const dialog=ref.current;
    dialog?.showModal();
    return ()=>dialog?.close();
  },[]);
  return <dialog ref={ref} className="chess-dialog" aria-label={label} onCancel={event=>{event.preventDefault();onCancel?.();}}>{children}</dialog>;
}

export default function ChessLaunch({handoff,userId,onReturn,onRematch,onFind}:Props) {
  const socketRef=useRef<Socket|null>(null),seq=useRef(0),audio=useRef<AudioContext|null>(null);
  const historyRef=useRef<HTMLDivElement>(null);
  const [received,setReceived]=useState<{value:Snapshot;at:number}|null>(null);
  const [connected,setConnected]=useState(false),[status,setStatus]=useState('Connecting');
  const [now,setNow]=useState(()=>performance.now());
  const [selected,setSelected]=useState<string|null>(null),[flipped,setFlipped]=useState(false);
  const [review,setReview]=useState<number|null>(null),[promotion,setPromotion]=useState<LegalMove[]|null>(null);
  const [confirm,setConfirm]=useState<'resign'|'leave'|null>(null);
  const [sound,setSound]=useState(()=>localStorage.getItem('guild_chess_sound')==='on');
  const [enablePremove,setEnablePremove]=useState(()=>localStorage.getItem('guild_chess_premove')==='on');
  const [queued,setQueued]=useState<[string,string]|null>(null),[abandoned,setAbandoned]=useState(false);
  const [settled,setSettled]=useState(false),[rematch,setRematch]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const soundEnabled=useRef(sound), moveCount=useRef<number|null>(null);
  const snapshot=received?.value;
  const color:Color=handoff.players[0]?.id===userId?'w':'b';
  const orientation=flipped?opposite(color):color;
  const moves=snapshot?.history??[], ply=review??moves.length, reviewing=review!==null;
  const fen=(ply===0?moves[0]?.before:moves[ply-1]?.after)??snapshot?.fen??opening;
  const pieces=fenPieces(fen);
  const previous=moves[ply-1];
  const checked=!reviewing&&snapshot?.check?Object.keys(pieces).find(square=>pieces[square].kind==='k'&&pieces[square].color===snapshot.turn):undefined;
  const legal=snapshot?.legalMoves??[];
  const myTurn=snapshot?.turn===color;
  const playing=snapshot?.outcome==='playing'&&!abandoned;
  const interactive=connected&&playing&&!reviewing&&Boolean(snapshot?.clockRunning);

  useEffect(()=>{
    const token=localStorage.getItem(tokenKey);
    if(!token){setStatus('Sign in again');return;}
    const socket=io(backendBase||window.location.origin,{path:handoff.connection.socketPath,transports:['websocket'],
      auth:{token,sessionId:handoff.sessionId},reconnectionAttempts:12});
    socketRef.current=socket;
    socket.on('connect',()=>{seq.current=0;setConnected(true);setStatus('Connected');});
    socket.on('disconnect',()=>{setConnected(false);setStatus('Reconnecting');});
    socket.on('connect_error',()=>{setConnected(false);setStatus('Connection unavailable');});
    socket.on('game:snapshot',(value:Snapshot)=>{
      if(value?.gameId!=='chess')return;
      const count=value.history.length;
      if(moveCount.current!==null&&moveCount.current<count&&soundEnabled.current&&audio.current?.state==='running'){
        const context=audio.current, tone=context.createOscillator(), gain=context.createGain(), start=context.currentTime;
        tone.frequency.setValueAtTime(value.history.at(-1)?.captured?260:390,start);
        gain.gain.setValueAtTime(.075,start);gain.gain.exponentialRampToValueAtTime(.001,start+.055);
        tone.connect(gain).connect(context.destination);tone.start();tone.stop(start+.06);
      }
      moveCount.current=count;
      const at=performance.now();setNow(at);setReceived({value,at});
    });
    socket.on('game:ended',(result:{status:string})=>{setSettled(true);if(result.status==='abandoned')setAbandoned(true);});
    return ()=>{socket.disconnect();socketRef.current=null;};
  },[handoff.sessionId,handoff.connection.socketPath]);

  useEffect(()=>{
    if(!snapshot?.clockRunning||!playing)return;
    const timer=window.setInterval(()=>setNow(performance.now()),100);
    return ()=>window.clearInterval(timer);
  },[snapshot?.clockRunning,playing]);
  useEffect(()=>{
    const list=historyRef.current;
    if(list&&!reviewing)list.scrollTop=list.scrollHeight;
  },[moves.length,reviewing]);
  useEffect(()=>{
    if(!rematch)return;
    const timer=window.setTimeout(()=>setRematch(false),90000);
    return ()=>window.clearTimeout(timer);
  },[rematch]);

  const send=(input:Record<string,unknown>)=>{
    const socket=socketRef.current;
    if(socket?.connected)socket.emit('game:input',{seq:++seq.current,...input});
  };
  const unlockSound=()=>{
    if(!soundEnabled.current||typeof AudioContext==='undefined')return;
    audio.current??=new AudioContext();
    if(audio.current.state==='suspended')void audio.current.resume().catch(()=>{});
  };
  const changeSound=()=>{
    const next=!sound;
    soundEnabled.current=next;setSound(next);localStorage.setItem('guild_chess_sound',next?'on':'off');
    if(next)unlockSound();
  };
  useEffect(()=>()=>{if(audio.current)void audio.current.close().catch(()=>{});audio.current=null;},[]);
  const move=(from:string,to:string)=>{
    if(!interactive||from===to)return;
    if(!myTurn){
      if(enablePremove&&pieces[from]?.color===color&&pieces[to]?.color!==color){setQueued([from,to]);setSelected(null);}
      return;
    }
    const choices=legal.filter(entry=>entry.from===from&&entry.to===to);
    if(!choices.length)return;
    if(choices.some(entry=>entry.promotion))setPromotion(choices);
    else send({from,to});
    setSelected(null);
  };
  useEffect(()=>{
    if(!queued||!myTurn||!interactive)return;
    setQueued(null);
    const options=snapshot?.legalMoves.filter(entry=>entry.from===queued[0]&&entry.to===queued[1])??[];
    if(options.some(entry=>entry.promotion))setPromotion(options);
    else if(options.length)send({from:queued[0],to:queued[1]});
  },[queued,myTurn,interactive,snapshot]);

  const canPick=(square:string)=>Boolean(interactive&&(myTurn||enablePremove)&&pieces[square]?.color===color);
  const choose=(square:string)=>{
    if(!interactive)return;
    if(canPick(square)){setSelected(selected===square?null:square);return;}
    if(selected)move(selected,square);
  };
  const selectPly=(target:number)=>{
    setReview(target===moves.length?null:target);
    setSelected(null);setQueued(null);setPromotion(null);
  };
  const player=(side:Color)=>handoff.players[side==='w'?0:1];
  const clock=(side:Color)=>{
    const initial=(handoff.config.clockSeconds??(handoff.config.mode==='rapid'?600:180))*1000;
    const remaining=(side==='w'?snapshot?.whiteMs:snapshot?.blackMs)??initial;
    return remaining-(playing&&snapshot?.clockRunning&&snapshot.turn===side&&received?Math.max(0,now-received.at):0);
  };
  const points=(side:Color)=>Object.values(pieces).reduce((total,piece)=>total+(piece.color===side?values[piece.kind]:-values[piece.kind]),0);
  const playerStrip=(side:Color)=>{
    const info=player(side), captured=moves.slice(0,ply).filter(entry=>entry.color===side).flatMap(entry=>entry.captured?[entry.captured]:[]);
    const active=playing&&snapshot?.turn===side;
    const online=snapshot?.connected[side==='w'?0:1];
    return <div className={`chess-player ${active?'active':''}`}>
      {info.avatarUrl?<img className="chess-avatar" src={info.avatarUrl} alt=""/>:<span className="chess-avatar fallback">{info.displayName.charAt(0)}</span>}
      <div className="chess-player-details">
        <div className="chess-player-name"><strong title={info.displayName}>{info.displayName}</strong><FlairBadge flair={info.flair}/></div>
        <small>{nameColor(side)} · {online?'Online':'Offline'}{active?' · To move':''}</small>
        {(captured.length>0||points(side)>0)&&<div className="chess-material" aria-label={`Captured ${captured.map(kind=>pieceNames[kind]).join(', ')}`}>
          {captured.map((kind,index)=><ChessPiece key={index} kind={kind} color={opposite(side)}/>)}
          {points(side)>0&&<span>+{points(side)}</span>}
        </div>}
      </div>
      <strong className={`chess-clock ${clock(side)<15000&&playing?'urgent':''}`} aria-label={`${nameColor(side)} clock`}>{time(clock(side))}</strong>
    </div>;
  };
  const findOpponent=async()=>{
    setBusy(true);setError('');
    try{await onFind();}catch(cause){setError((cause as Error).message);}finally{setBusy(false);}
  };
  const requestRematch=async()=>{
    setBusy(true);setError('');
    try{const result=await api.rematch(handoff.sessionId);if(result.handoff)onRematch(result.handoff);else setRematch(true);}
    catch(cause){setError((cause as Error).message);}finally{setBusy(false);}
  };
  const finalWinner=snapshot?.outcome==='white'?player('w'):snapshot?.outcome==='black'?player('b'):null;

  return createPortal(<main className="guild-chess" onPointerDown={unlockSound} onKeyDown={unlockSound}>
    <header className="chess-header">
      <button type="button" onClick={()=>playing?setConfirm('leave'):onReturn()}><ArrowLeft size={17}/> Arcade</button>
      <h1>Campus Chess</h1>
      <span className={connected?'chess-online':''} role="status">{status}</span>
    </header>
    <div className="chess-layout">
      <section className="chess-play" aria-label="Match">
        {playerStrip(opposite(orientation))}
        <ChessBoard fen={fen} orientation={orientation} selected={selected} checked={checked}
          legal={interactive?legal.filter(entry=>entry.from===selected):[]} premove={queued??undefined}
          previous={previous?{from:previous.from,to:previous.to,key:`${ply}-${previous.san}`}:undefined}
          animated={!reviewing} canPick={canPick} onSelect={choose} onDrag={move}/>
        {playerStrip(orientation)}
      </section>
      <aside className="chess-panel" aria-label="Match controls">
        <div className="chess-panel-heading">
          <div><small>Time control</small><h2>{chessTimeLabel(handoff.config.mode)}</h2></div>
          <div className="chess-tools">
            <button onClick={()=>setFlipped(value=>!value)} aria-label="Flip board" title="Flip board"><RotateCcw size={18}/></button>
            <button onClick={changeSound} aria-label="Move sounds" aria-pressed={sound} title="Move sounds">{sound?<Volume2 size={18}/>:<VolumeX size={18}/>}</button>
          </div>
        </div>
        <div className="chess-turn"><span>{!snapshot?.clockRunning&&playing?'Waiting for both players':playing?`${nameColor(snapshot.turn)} to move`:'Match status'}</span>
          {checked&&<strong>Check</strong>}{reviewing&&<button onClick={()=>selectPly(moves.length)}>Live board</button>}</div>
        <h3>Move history</h3>
        <div ref={historyRef} className="chess-history" aria-label="Move history">
          {moves.length===0&&<p>Opening position</p>}
          {Array.from({length:Math.ceil(moves.length/2)},(_,index)=><div className="chess-move-row" key={index}>
            <span>{index+1}.</span>{[index*2,index*2+1].map(i=>moves[i]?<button key={i} onClick={()=>selectPly(i+1)} aria-current={ply===i+1?'step':undefined}>{moves[i].san}</button>:<span key={i}/>)}
          </div>)}
        </div>
        <div className="chess-history-nav">
          <button aria-label="First position" disabled={ply===0} onClick={()=>selectPly(0)}><ChevronsLeft size={18}/></button>
          <button aria-label="Previous move" disabled={ply===0} onClick={()=>selectPly(ply-1)}><ChevronLeft size={18}/></button>
          <button aria-label="Next move" disabled={ply>=moves.length} onClick={()=>selectPly(ply+1)}><ChevronRight size={18}/></button>
          <button aria-label="Latest position" disabled={ply>=moves.length} onClick={()=>selectPly(moves.length)}><ChevronsRight size={18}/></button>
        </div>
        {playing&&<div className="chess-secondary">
          <label><input type="checkbox" checked={enablePremove} onChange={event=>{const next=event.target.checked;setEnablePremove(next);setQueued(null);localStorage.setItem('guild_chess_premove',next?'on':'off');}}/> Premoves</label>
          {queued&&<button onClick={()=>setQueued(null)}>Cancel premove</button>}
          {snapshot.drawOfferedBy&&snapshot.drawOfferedBy!==userId?<div className="chess-draw-actions">
            <button disabled={!connected} onClick={()=>send({acceptDraw:true})}>Accept draw</button>
            <button disabled={!connected} onClick={()=>send({declineDraw:true})}>Decline</button>
          </div>:<button disabled={!connected||Boolean(snapshot.drawOfferedBy)} onClick={()=>send({offerDraw:true})}>{snapshot.drawOfferedBy?'Draw offered':'Offer draw'}</button>}
          <button disabled={!connected} onClick={()=>setConfirm('resign')}><Flag size={15}/> Resign</button>
        </div>}
      </aside>
    </div>
    {promotion&&playing&&myTurn&&<ChessDialog label="Promote pawn" onCancel={()=>setPromotion(null)}>
      <h2>Promote pawn</h2>
      <div className="chess-promotion">{promotion.map(option=><button key={option.promotion} aria-label={`Promote to ${pieceNames[option.promotion!]}`}
        onClick={()=>{send({from:option.from,to:option.to,promotion:option.promotion});setPromotion(null);}}><ChessPiece kind={option.promotion!} color={color}/></button>)}</div>
      <button onClick={()=>setPromotion(null)}>Cancel</button>
    </ChessDialog>}
    {confirm&&playing&&<ChessDialog label={confirm==='resign'?'Confirm resignation':'Leave match'} onCancel={()=>setConfirm(null)}>
      <h2>{confirm==='resign'?'Resign this match?':'Return to the Arcade?'}</h2>
      <p>{confirm==='resign'?'Your opponent will win if they can still give checkmate.':'Your clock can continue while your opponent is connected.'}</p>
      <div className="chess-dialog-actions"><button onClick={()=>setConfirm(null)}>Keep playing</button><button onClick={()=>{
        if(confirm==='resign')send({resign:true});else onReturn();setConfirm(null);
      }}>{confirm==='resign'?'Confirm resignation':'Leave match'}</button></div>
    </ChessDialog>}
    {(abandoned||snapshot&&snapshot.outcome!=='playing')&&<ChessDialog label="Match result">
      <small>{chessTimeLabel(handoff.config.mode)}</small>
      <h2>{abandoned?'Match abandoned':finalWinner?`${finalWinner.displayName} wins`:'Draw'}</h2>
      <p>{abandoned?'Both players left the match.':reasons[snapshot?.reason??'']??'Match complete'}</p>
      <p>Duration: {Math.floor((snapshot?.elapsedMs??0)/60000)}m {Math.floor((snapshot?.elapsedMs??0)/1000)%60}s</p>
      <div className="chess-dialog-actions">
        {!abandoned&&<button disabled={!settled||busy||rematch} onClick={()=>void requestRematch()}>{rematch?'Rematch requested':'Rematch'}</button>}
        <button disabled={busy} onClick={()=>void findOpponent()}>Find another opponent</button>
        <button onClick={onReturn}>Return to Arcade</button>
      </div>
      {error&&<p role="alert">{error}</p>}
    </ChessDialog>}
  </main>, document.body);
}
