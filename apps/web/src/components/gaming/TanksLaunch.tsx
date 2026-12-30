import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { io, type Socket } from 'socket.io-client';
import { ArrowLeft, Maximize, Minimize, Radio } from 'lucide-react';
import { backendBase, tokenKey } from '../../services/api';
import type { Handoff } from '../../services/types';
import { PIGMENTS, tanksRenderer, type Frame, type TanksSnapshot } from './tanksRenderer';
import './tanks.css';

type Result = { status: string; players: Array<{ userId: string; score: number; rank: number; winner: boolean }> };
type Connection = 'Connecting' | 'Live' | 'Reconnecting' | 'Connection interrupted' | 'Session expired';

export default function TanksLaunch({ handoff,userId,onReturn }: { handoff: Handoff; userId: string; onReturn: () => void }) {
  const view=useRef<HTMLElement>(null);
  const canvas=useRef<HTMLCanvasElement>(null);
  const playfield=useRef<HTMLDivElement>(null);
  const socket=useRef<Socket|null>(null);
  const frame=useRef<Frame|null>(null);
  const seq=useRef(0);
  const activeInput=useRef<number|'space'|null>(null);
  const [state,setState]=useState<TanksSnapshot|null>(null);
  const [connection,setConnection]=useState<Connection>('Connecting');
  const [result,setResult]=useState<Result|null>(null);
  const [fullscreen,setFullscreen]=useState(false);
  const [fullscreenError,setFullscreenError]=useState(false);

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
          old.roundWinner!==value.roundWinner||old.boss?.hp!==value.boss?.hp||old.players.some((tank,i)=>{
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
    if (canvas.current&&playfield.current) return tanksRenderer(canvas.current,playfield.current,()=>frame.current,userId);
  },[userId]);

  useEffect(()=>{
    const changed=()=>setFullscreen(document.fullscreenElement===view.current);
    document.addEventListener('fullscreenchange',changed);
    return ()=>document.removeEventListener('fullscreenchange',changed);
  },[]);

  async function toggleFullscreen() {
    const element=view.current;
    if (!element) return;
    setFullscreenError(false);
    try {
      if (document.fullscreenElement===element) await document.exitFullscreen();
      else await element.requestFullscreen();
    } catch {
      setFullscreenError(true);
    }
  }

  function exitToArcade() {
    if (document.fullscreenElement&&document.fullscreenElement===view.current) void document.exitFullscreen().catch(()=>{});
    onReturn();
  }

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
  const boss=state?.boss;
  const winner=result?.players.find(player=>player.winner);
  const cancelled=result&&result.status!=='completed';
  const rank=result?.players.find(player=>player.userId===userId);
  const describeScore=(score:number)=>score+' '+(handoff.config.map==='Iron Titan'?(score===1?'point':'points'):(score===1?'round win':'round wins'));
  const message=state?.phase==='waiting'||!state?'Waiting for tanks':
    state.phase==='countdown'?String(state.seconds):
    state.phase==='intermission'?(state.roundWinner?name(state.roundWinner)+' wins the round':'Round drawn'):
    state.phase==='finished'?'Final score':!me?.alive?'Eliminated':null;

  return createPortal(<main ref={view} className="tank-game" aria-label="Campus Tanks">
    <button type="button" className="tank-arena" aria-label="Fire or hold to drive" onContextMenu={event=>event.preventDefault()}
        onPointerDown={event=>{
          if(event.isPrimary && event.button===0 && beginInput(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerUp={event=>releaseInput(event.pointerId)} onPointerCancel={event=>releaseInput(event.pointerId)}
        onLostPointerCapture={event=>releaseInput(event.pointerId)} onBlur={()=>releaseInput()}
        onClick={event=>{if(event.detail===0&&beginInput('space')) releaseInput('space');}}>
      <canvas ref={canvas} aria-label="Campus Tanks arena"/>
    </button>
    <div className="tank-overlays">
      <header className="tank-top">
        <button className="tank-control" aria-label="Exit to Arcade" onClick={exitToArcade}><ArrowLeft size={17}/> <span>Arcade</span></button>
        <div className="tank-round-stack">
          <div className="tank-round" title={handoff.config.map+' arena'}>
            {message||fullscreenError?<span role="status">{fullscreenError?'Fullscreen unavailable':message}</span>:<>
              <span>Round {state?.round??1}/{state?.totalRounds??3}</span>
              <span className="tank-timer" aria-label="Round timer">{state?.seconds}s</span>
            </>}
          </div>
          {boss&&<div className="tank-boss-health" role="meter" aria-label="Iron Titan health" aria-valuemin={0} aria-valuemax={boss.maxHp} aria-valuenow={boss.hp}>
            <span>Iron Titan</span>
            <div className="tank-boss-segments" aria-hidden="true">
              {Array.from({length:boss.maxHp},(_,index)=><i key={index} data-intact={index<boss.hp}/>)}
            </div>
          </div>}
        </div>
        <div className="tank-window">
          <span className="tank-connection" data-live={connection==='Live'} title={connection} aria-label={connection}><Radio size={15}/></span>
          {document.fullscreenEnabled&&<button className="tank-control" onClick={()=>void toggleFullscreen()}
            aria-label={fullscreen?'Exit fullscreen':'Enter fullscreen'} title={fullscreen?'Exit fullscreen':'Enter fullscreen'}>
            {fullscreen?<Minimize size={17}/>:<Maximize size={17}/>}
          </button>}
        </div>
      </header>
      <div className="tank-playfield" ref={playfield}/>
      <div className="tank-hud" role="group" aria-label="Round scoreboard" style={{'--player-count':state?.players.length??0} as CSSProperties}>
        {(state?.players??[]).map(tank=><div className="tank-score" aria-label={name(tank.id)} title={name(tank.id)} key={tank.id}
          data-eliminated={state?.phase==='playing'&&!tank.alive} data-own={tank.id===userId}
          style={{'--team':PIGMENTS[tank.color]?.light} as CSSProperties}>
          <span className="tank-score-name"><i/><span>{name(tank.id)}</span></span>
          <span className="tank-score-count" aria-label={describeScore(tank.score)}>{tank.score}</span>
          <span className="tank-magazine" aria-label={tank.ammo+' ammo'}>{Array.from({length:state?.maxAmmo??3},(_,index)=><i key={index} data-loaded={index<tank.ammo}/>)}</span>
        </div>)}
      </div>
    </div>
    {result&&<div className="tank-finish" role="region" aria-label="Match result">
      <div>
        <h2>{cancelled?'Match ended':winner?name(winner.userId)+' wins':'Draw'}</h2>
        {!cancelled&&rank&&<p>Rank {rank.rank} · {describeScore(rank.score)}</p>}
        <button className="tank-control" onClick={exitToArcade}>Return to Arcade</button>
      </div>
    </div>}
  </main>,document.body);
}
