import { useId, useLayoutEffect, useRef } from 'react';
import { Check, Copy, Crown, Gamepad2, LogOut, Radio, X } from 'lucide-react';
import type { Game, Room } from '../../services/types';
import FlairBadge from '../profile/FlairBadge';
import { chessTimeLabel } from './chessTime';
import './readyRoom.css';

type Player = Omit<Room['players'][number], 'ready'> & { ready?: boolean };

export function PlayerTile({ player, compact = false }: { player: Player; compact?: boolean }) {
  return <div className={`player-tile ${compact ? 'compact' : ''}`}>
    <div className="avatar-wrap">
      {player.avatarUrl && <img src={player.avatarUrl} alt="" />}
      {player.isHost && <span className="crown" aria-label="Host"><Crown size={11} fill="currentColor" /></span>}
    </div>
    <strong title={player.displayName}>{player.displayName}</strong>
    <FlairBadge flair={player.flair} />
    <span className={player.ready ? 'ready-text' : 'waiting-text'}>{player.ready ? 'READY' : 'WAITING'}</span>
  </div>;
}

type Props = {
  userId: string;
  room: Room;
  game?: Game;
  onLeave: () => void;
  onReady: () => void;
  onStart: () => void;
  onCopy: () => void;
  onInvite: () => void;
};

export default function ReadyRoom({ userId, room, game, onLeave, onReady, onStart, onCopy, onInvite }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const rosterId = useId();
  const isHost = room.hostId === userId;
  const canStart = room.players.length >= (['chess', 'tankwars'].includes(room.gameId) ? 2 : 1) && room.players.every(player => player.ready);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return <dialog ref={dialogRef} className="ready-room" aria-labelledby={titleId} onCancel={event => {
    event.preventDefault();
    onLeave();
  }}>
    <header className="ready-room-header">
      <div className="ready-room-title">
        <span className="eyebrow">{room.visibility === 'private' ? 'Private session' : 'Public room'}{game && ` // ${game.name}`}</span>
        <h2 id={titleId}>Ready <em>Room</em></h2>
      </div>
      <div className="ready-room-actions">
        <button type="button" className="btn outline" onClick={onInvite}>Invite</button>
        <button type="button" className="btn danger" onClick={onLeave}><LogOut size={14} /> Leave room</button>
      </div>
      <button type="button" className="icon-btn ready-room-close" onClick={onLeave} aria-label="Close room"><X size={18} /></button>
    </header>

    <div className="ready-room-body">
      <div className="room-info">
        <button type="button" className="code-box" onClick={onCopy} aria-label={`Copy room code ${room.code}`}>
          <span>Room code <Copy size={12} /></span><strong>{room.code}</strong>
        </button>
        <div className="room-config">
          <span><small>Map</small>{room.map}</span>
          <span><small>{room.gameId === 'chess' ? 'Time control' : 'Mode'}</small>{room.gameId === 'chess' ? chessTimeLabel(room.mode) : room.mode.toUpperCase()}</span>
          <span><small>Players</small>{room.players.length} / {room.maxPlayers}</span>
        </div>
      </div>
      <div className="room-player-head">
        <span id={rosterId} className="eyebrow">Squad roster</span>
        <span>{room.players.length} {room.players.length === 1 ? 'operative' : 'operatives'}</span>
      </div>
      <div className="ready-room-roster" role="region" aria-labelledby={rosterId} tabIndex={0}>
        <div className="room-slots">
          {room.players.map(player => <PlayerTile key={player.id} player={player} />)}
          {Array.from({ length: Math.max(0, room.maxPlayers - room.players.length) }, (_, index) =>
            <div className="empty-slot" key={index}><span aria-hidden="true">+</span>
              <strong>{room.visibility === 'public' ? 'Open slot' : 'Invite slot'}</strong>
            </div>)}
        </div>
      </div>
    </div>

    <footer className="ready-room-footer">
      <div className="signal-note"><Radio size={16} /><span><b>Signaling ready</b><small>Game opens here when the host starts.</small></span></div>
      <div className="room-controls">
        {isHost ? <button type="button" className="btn primary start-btn" onClick={onStart} disabled={!canStart}>
          <Gamepad2 size={16} />{canStart ? 'Start match' : 'Waiting for players'}
        </button> : <>
          <button type="button" className="btn outline ready-btn" onClick={onReady}><Check size={15} />
            {room.players.find(player => player.id === userId)?.ready ? 'Unready' : "I'm ready"}
          </button>
          <span className="wait-label"><span className="blink">●</span> Waiting for host</span>
        </>}
      </div>
    </footer>
  </dialog>;
}
