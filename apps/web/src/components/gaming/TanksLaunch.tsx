import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { io, type Socket } from 'socket.io-client';
import { ArrowLeft, Crosshair, Radio } from 'lucide-react';
import { backendBase, tokenKey } from '../../services/api';
import type { Handoff } from '../../services/types';
import { PIGMENTS, tanksRenderer, type Frame, type TanksSnapshot } from './tanksRenderer';
import './tanks.css';

type Result = { status: string; players: Array<{ userId: string; score: number; rank: number; winner: boolean }> };
type Connection = 'Connecting' | 'Live' | 'Reconnecting' | 'Connection interrupted' | 'Session expired';

export default function TanksLaunch({ handoff,userId,onReturn }: { handoff: Handoff; userId: string; onReturn: () => void }) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const socket=useRef<Socket|null>(null);
  const frame=useRef<Frame|null>(null);
  const seq=useRef(0);
  const activeInput=useRef<number|'space'|null>(null);
  const [state,setState]=useState<TanksSnapshot|null>(null);
  const [connection,setConnection]=useState<Connection>('Connecting');
  const [result,setResult]=useState<Result|null>(null);

  function beginInput(source: number|'space') {
    const match=frame.current?.state;
    if (activeInput.current!==null || !socket.current?.connected || match?.phase!=='playing' ||
        !match.players.some(tank=>tank.id===userId&&tank.alive)) return false;
    activeInput.current=source;
    socket.current.emit('game:input',{seq:++seq.current,tankAction:'press'});
    return true;
  }

  function releaseInput(source?: number|'space') {
    if (activeInput.current===null || source!==undefined && source!==activeInput.current) return;
    activeInput.current=null;
    if (socket.current?.connected) socket.current.emit('game:input',{seq:++seq.current,tankAction:'release'});
  }

  useEffect(()=>{
    const token=localStorage.getItem(tokenKey);
    if (!token) {
      setConnection('Session expired');
      return;
    }
    const room=io(backendBase||window.location.origin,{
      path:handoff.connection.socketPath,transports:['websocket'],auth:{token,sessionId:handoff.sessionId},reconnectionAttempts:12,
    });
    socket.current=room;
    room.on('connect',()=>setConnection('Live'));
    room.on('disconnect',()=>{
      releaseInput();
      setConnection('Reconnecting');
    });
    room.on('connect_error',()=>setConnection('Connection interrupted'));
    room.on('game:snapshot',(value: TanksSnapshot)=>{
      if (value?.gameId!=='tankwars') return;
      const received=performance.now(), last=frame.current;
      frame.current={state:value,previous:last?.state??null,received,interval:last?Math.max(30,Math.min(85,received-last.received)):50};
      if (value.phase!=='playing'||!value.players.some(tank=>tank.id===userId&&tank.alive)) releaseInput();
      setState(old=>{
        const changed=!old||old.phase!==value.phase||old.round!==value.round||old.seconds!==value.seconds||
          old.roundWinner!==value.roundWinner||old.players.some((tank,i)=>{
            const next=value.players[i];
            return !next||tank.ammo!==next.ammo||tank.alive!==next.alive||tank.online!==next.online||tank.score!==next.score;
          });
        return changed?value:old;
      });
    });
    room.on('game:ended',(value: Result)=>{
      releaseInput();
      setResult(value);
    });
    const keepAlive=window.setInterval(()=>{
      if(activeInput.current!==null&&room.connected) room.volatile.emit('game:input',{seq:++seq.current,tankAction:'hold'});
    },100);
    return ()=>{
      clearInterval(keepAlive);
      releaseInput();
      room.removeAllListeners();
      room.disconnect();
      socket.current=null;
    };
  },[handoff.sessionId,handoff.connection.socketPath,userId]);

  useEffect(()=>{
    if (canvas.current) return tanksRenderer(canvas.current,()=>frame.current,userId);
  },[userId]);

  useEffect(()=>{
    const keydown=(event: KeyboardEvent)=>{
      if (event.code!=='Space'||event.defaultPrevented) return;
      const target=event.target;
      if (target instanceof Element && target.closest('input,textarea,select,[contenteditable],a,button:not(.tank-arena)')) return;
      event.preventDefault();
      if (!event.repeat) beginInput('space');
    };
    const keyup=(event: KeyboardEvent)=>{
      if (event.code==='Space'&&activeInput.current==='space') {
        event.preventDefault();
        releaseInput('space');
      }
    };
    const blur=()=>releaseInput();
    const visibility=()=>{if(document.hidden) releaseInput();};
    window.addEventListener('keydown',keydown);
    window.addEventListener('keyup',keyup);
    window.addEventListener('blur',blur);
    window.addEventListener('pagehide',blur);
    document.addEventListener('visibilitychange',visibility);
    return ()=>{
      window.removeEventListener('keydown',keydown);
      window.removeEventListener('keyup',keyup);
      window.removeEventListener('blur',blur);
      window.removeEventListener('pagehide',blur);
      document.removeEventListener('visibilitychange',visibility);
    };
  },[userId]);
  const name=(id: string|null)=>handoff.players.find(player=>player.id===id)?.displayName??'Player';
  const me=state?.players.find(player=>player.id===userId);
  const winner=result?.players.find(player=>player.winner);
  const cancelled=result&&result.status!=='completed';
  const rank=result?.players.find(player=>player.userId===userId);
  const message=state?.phase==='waiting'||!state?'Waiting for tanks':
    state.phase==='countdown'?String(state.seconds):
    state.phase==='intermission'?(state.roundWinner?name(state.roundWinner)+' wins the round':'Round drawn'):
    state.phase==='finished'?'Final score':!me?.alive?'Eliminated':null;

  return createPortal(<main className="tank-game" aria-label="Campus Tanks">
    <header className="tank-top">
      <button className="tank-back" onClick={onReturn}><ArrowLeft size={17}/> Arcade</button>
      <div className="tank-title"><h1>Campus Tanks</h1><span>{handoff.config.map} arena</span></div>
      <span className="tank-connection" data-live={connection==='Live'}><Radio size={14}/> {connection}</span>
    </header>
    <div className="tank-hud" role="group" aria-label="Round scoreboard">
      {(state?.players??[]).map(tank=><div className="tank-score" aria-label={name(tank.id)} key={tank.id}
        data-eliminated={state?.phase==='playing'&&!tank.alive} style={{'--team':PIGMENTS[tank.color]?.light} as CSSProperties}>
        <span className="tank-score-name"><i/>{name(tank.id)}{tank.id===userId&&<small>you</small>}</span>
        <span className="tank-score-count" aria-label={tank.score+' round wins'}>{tank.score}</span>
        <span className="tank-magazine" aria-label={tank.ammo+' ammo'}>{Array.from({length:state?.maxAmmo??3},(_,index)=><i key={index} data-loaded={index<tank.ammo}/>)}</span>
      </div>)}
    </div>
    <section className="tank-stage">
      <button type="button" className="tank-arena" aria-label="Fire or hold to drive" onContextMenu={event=>event.preventDefault()}
        onPointerDown={event=>{
          if(event.isPrimary && event.button===0 && beginInput(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerUp={event=>releaseInput(event.pointerId)} onPointerCancel={event=>releaseInput(event.pointerId)}
        onLostPointerCapture={event=>releaseInput(event.pointerId)} onBlur={()=>releaseInput()}
        onClick={event=>{if(event.detail===0&&beginInput('space')) releaseInput('space');}}>
        <canvas ref={canvas} aria-label="Campus Tanks arena"/>
      </button>
      {message&&!result&&<div className="tank-toast" role="status">{message}</div>}
      {result&&<div className="tank-finish" role="region" aria-label="Match result">
        <div>
          <h2>{cancelled?'Match ended':winner?name(winner.userId)+' wins':'Draw'}</h2>
          {!cancelled&&rank&&<p>Rank {rank.rank} · {rank.score} {rank.score===1?'round win':'round wins'}</p>}
          <button className="tank-back" onClick={onReturn}>Return to Arcade</button>
        </div>
      </div>}
    </section>
    <footer className="tank-bottom">
      <span>Round {state?.round??1} / {state?.totalRounds??3}</span>
      <span><Crosshair size={16}/> Press to fire · Hold to drive</span>
      <span className="tank-timer" aria-label="Round timer">{state?.phase==='playing'?state.seconds+'s':'—'}</span>
    </footer>
  </main>,document.body);
}
