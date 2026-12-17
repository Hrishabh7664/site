import React, { useEffect, useMemo, useRef, useState } from "react";
import { Chess, type PieceSymbol, type Square } from "chess.js";
import type { Socket } from "socket.io-client";
import "./chess.css";

export type ChessColor = "w" | "b";

export interface LobbyPlayer {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  flair: string | null;
  isHost: boolean;
}

export interface Handoff {
  sessionId: string;
  gameId: string;
  roomCode: string;
  hostId: string;
  connection: { mode: "host_authoritative"; signalingRoom: string };
  players: LobbyPlayer[];
  config: { map: string; mode: string; maxPlayers: number; durationSeconds: number };
}

interface ServerPlayerInfo extends LobbyPlayer {
  color: ChessColor;
  connected: boolean;
}

interface ServerMoveRecord {
  san: string;
  from: string;
  to: string;
  color: ChessColor;
  piece: PieceSymbol;
  captured?: PieceSymbol;
  promotion?: PieceSymbol;
}

interface ServerMatchState {
  roomCode: string;
  mode: string;
  fen: string;
  turn: ChessColor;
  status: "playing" | "checkmate" | "stalemate" | "draw" | "resigned" | "timeout";
  winner: ChessColor | null;
  resultReason: string | null;
  inCheck: boolean;
  lastMove: { from: string; to: string } | null;
  history: ServerMoveRecord[];
  captured: { w: PieceSymbol[]; b: PieceSymbol[] };
  players: {
    w: ServerPlayerInfo;
    b: ServerPlayerInfo | null;
  };
  clocksMs: { w: number; b: number };
  clockStarted: boolean;
  lastMoveAt: number | null;
  serverNow: number;
  drawOfferBy: ChessColor | null;
  rematchVotes: ChessColor[];
}

export interface ChessGameProps {
  handoff: Handoff;
  currentUserId: string;
  socket: Socket;
  onReturnToLobby: () => void;
}

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
const PIECE_UNICODE: Record<ChessColor, Record<PieceSymbol, string>> = {
  w: { k: "♔", q: "♕", r: "♖", b: "♗", n: "♘", p: "♙" },
  b: { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" },
};

function toSquare(r: number, c: number): Square {
  return `${FILES[c]}${8 - r}` as Square;
}

function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function PieceSvg({ color, type }: { color: ChessColor; type: PieceSymbol }) {
  const fill = color === "w" ? "#ffffff" : "#111827";
  const stroke = color === "w" ? "#1e293b" : "#e2e8f0";
  const inner = color === "w" ? "#1e293b" : "#e2e8f0";

  return (
    <svg className="chess-piece-svg" viewBox="0 0 45 45" aria-hidden="true">
      {type === "p" && (
        <>
          <circle cx="22.5" cy="14" r="5.5" fill={fill} stroke={stroke} strokeWidth="2" />
          <path d="M16 33c0-5 3-9 6.5-11.5C26 24 29 28 29 33H16z" fill={fill} stroke={stroke} strokeWidth="2" />
          <rect x="12" y="34" width="21" height="4" rx="1.5" fill={fill} stroke={stroke} strokeWidth="2" />
        </>
      )}
      {type === "r" && (
        <>
          <path
            d="M12 10h4v4h4v-4h5v4h4v-4h4v8l-3 3v12H15V21l-3-3v-8z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <rect x="11" y="34" width="23" height="4" rx="1.5" fill={fill} stroke={stroke} strokeWidth="2" />
        </>
      )}
      {type === "n" && (
        <>
          <path
            d="M14 34l2-12-4-2 3-8 6-3 3 3c4 1 8 5 8 12v10H14z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <circle cx="19" cy="16" r="1.5" fill={inner} />
          <rect x="11" y="34" width="23" height="4" rx="1.5" fill={fill} stroke={stroke} strokeWidth="2" />
        </>
      )}
      {type === "b" && (
        <>
          <ellipse cx="22.5" cy="10" rx="2.5" ry="2.5" fill={fill} stroke={stroke} strokeWidth="2" />
          <path d="M15 33c0-7 3.5-14 7.5-19 4 5 7.5 12 7.5 19H15z" fill={fill} stroke={stroke} strokeWidth="2" />
          <path d="M19 20l7 5" stroke={inner} strokeWidth="2" strokeLinecap="round" />
          <rect x="11" y="34" width="23" height="4" rx="1.5" fill={fill} stroke={stroke} strokeWidth="2" />
        </>
      )}
      {type === "q" && (
        <>
          <circle cx="9" cy="14" r="2.2" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <circle cx="15.5" cy="10" r="2.2" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <circle cx="22.5" cy="8.5" r="2.2" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <circle cx="29.5" cy="10" r="2.2" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <circle cx="36" cy="14" r="2.2" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <path
            d="M10 17l5 16h15l5-16-6.5 7-6-10-6 10L10 17z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <rect x="11" y="34" width="23" height="4" rx="1.5" fill={fill} stroke={stroke} strokeWidth="2" />
        </>
      )}
      {type === "k" && (
        <>
          <path d="M22.5 7v7M19 10.5h7" stroke={stroke} strokeWidth="2.4" strokeLinecap="round" />
          <path
            d="M13 33c-2-6 1-13 9.5-13S34 27 32 33H13z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <rect x="11" y="34" width="23" height="4" rx="1.5" fill={fill} stroke={stroke} strokeWidth="2" />
        </>
      )}
    </svg>
  );
}

export function ChessGame({ handoff, currentUserId, socket, onReturnToLobby }: ChessGameProps) {
  const [match, setMatch] = useState<ServerMatchState | null>(null);
  const [displayClocks, setDisplayClocks] = useState<{ w: number; b: number }>({ w: 600_000, b: 600_000 });
  const [selectedSq, setSelectedSq] = useState<Square | null>(null);
  const [dragFromSq, setDragFromSq] = useState<Square | null>(null);
  const [illegalSq, setIllegalSq] = useState<Square | null>(null);
  const [pendingPromo, setPendingPromo] = useState<{ from: Square; to: Square } | null>(null);
  const [confirmResign, setConfirmResign] = useState(false);
  const [manualFlip, setManualFlip] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const serverOffsetRef = useRef(0);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  };

  useEffect(() => {
    const joinMatch = () => {
      socket.emit("chess:join", { code: handoff.roomCode });
    };

    const onState = (next: ServerMatchState) => {
      serverOffsetRef.current = next.serverNow - Date.now();
      setMatch(next);
      setDisplayClocks({ ...next.clocksMs });
      setSelectedSq(null);
      setDragFromSq(null);
    };

    const onError = (err: { message?: string }) => {
      showToast(err.message || "Invalid action");
    };

    socket.on("chess:state", onState);
    socket.on("chess:error", onError);
    socket.on("connect", joinMatch);
    joinMatch();

    return () => {
      socket.off("chess:state", onState);
      socket.off("chess:error", onError);
      socket.off("connect", joinMatch);
    };
  }, [handoff.roomCode, socket]);

  // Smooth client clock interpolation synchronized with server timestamps
  useEffect(() => {
    if (!match || match.status !== "playing" || !match.clockStarted || match.lastMoveAt === null) {
      return;
    }
    const tick = () => {
      const serverNowEst = Date.now() + serverOffsetRef.current;
      const elapsed = Math.max(0, serverNowEst - (match.lastMoveAt ?? serverNowEst));
      setDisplayClocks({
        w: match.turn === "w" ? Math.max(0, match.clocksMs.w - elapsed) : match.clocksMs.w,
        b: match.turn === "b" ? Math.max(0, match.clocksMs.b - elapsed) : match.clocksMs.b,
      });
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [match]);

  const chess = useMemo(() => new Chess(match?.fen), [match?.fen]);
  const board = useMemo(() => chess.board(), [chess]);

  const yourColor: ChessColor | "spectator" = useMemo(() => {
    if (!match) return currentUserId === handoff.hostId ? "w" : "b";
    if (match.players.w.id === currentUserId) return "w";
    if (match.players.b?.id === currentUserId) return "b";
    return "spectator";
  }, [match, currentUserId, handoff.hostId]);

  const flipped = manualFlip ? yourColor !== "b" : yourColor === "b";

  const legalTargets = useMemo(() => {
    const activeSq = dragFromSq || selectedSq;
    if (!activeSq || !match || match.status !== "playing" || match.turn !== yourColor) {
      return new Map<Square, boolean>();
    }
    const moves = chess.moves({ square: activeSq, verbose: true });
    const map = new Map<Square, boolean>();
    for (const m of moves) map.set(m.to, Boolean(m.captured));
    return map;
  }, [chess, selectedSq, dragFromSq, match, yourColor]);

  const attemptMove = (from: Square, to: Square) => {
    if (!match || match.status !== "playing" || match.turn !== yourColor) return;
    const moves = chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
    if (moves.length === 0) {
      setIllegalSq(to);
      window.setTimeout(() => setIllegalSq(null), 260);
      return;
    }

    if (moves.some((m) => m.promotion)) {
      setPendingPromo({ from, to });
      return;
    }
    socket.emit("chess:move", { code: handoff.roomCode, from, to });
    setSelectedSq(null);
    setDragFromSq(null);
  };

  const handleSquareClick = (sq: Square, piece: { color: ChessColor; type: PieceSymbol } | null) => {
    if (!match || match.status !== "playing" || match.turn !== yourColor) return;

    if (selectedSq) {
      if (legalTargets.has(sq)) {
        attemptMove(selectedSq, sq);
        return;
      }
      if (piece && piece.color === yourColor) {
        setSelectedSq((prev) => (prev === sq ? null : sq));
        return;
      }
      setIllegalSq(sq);
      window.setTimeout(() => setIllegalSq(null), 260);
      setSelectedSq(null);
      return;
    }

    if (piece && piece.color === yourColor) {
      setSelectedSq(sq);
    }
  };

  const statusText = useMemo(() => {
    if (!match) return "Connecting to match...";
    if (!match.players.b) return "Waiting for opponent...";
    if (match.status === "playing") {
      if (match.inCheck) return match.turn === yourColor ? "Check! Your Turn" : "Check! Opponent's Turn";
      return match.turn === yourColor ? "Your Turn" : "Opponent's Turn";
    }
    if (match.winner) {
      if (yourColor === "spectator") return `${match.winner === "w" ? "White" : "Black"} Won`;
      return match.winner === yourColor ? "You Won!" : "You Lost";
    }
    return "Game Drawn";
  }, [match, yourColor]);

  const renderPlayerCard = (color: ChessColor) => {
    const p = match?.players[color] ?? null;
    const isActive = match?.status === "playing" && match.turn === color;
    const oppColor: ChessColor = color === "w" ? "b" : "w";
    const captured = match?.captured[color] ?? [];

    return (
      <div className={`chess-player-row ${isActive ? "active" : ""}`}>
        <div className="chess-player-left">
          {p?.avatarUrl && <img className="chess-avatar" src={p.avatarUrl} alt={p.username} />}
          <span className={`chess-swatch ${color}`} />
          <div style={{ minWidth: 0 }}>
            <div className="chess-player-name">
              {p ? p.username : "Waiting..."} {p?.id === currentUserId ? "(You)" : ""}
            </div>
            <div className="chess-player-sub">
              <span>{color === "w" ? "White" : "Black"}</span>
              {p && (
                <>
                  <span className={`chess-conn-dot ${p.connected ? "on" : "off"}`} />
                  <span>{p.connected ? "Connected" : "Disconnected"}</span>
                </>
              )}
            </div>
            {captured.length > 0 && (
              <div style={{ fontSize: 12, color: "#8b949e" }}>
                {captured.map((t) => PIECE_UNICODE[oppColor][t]).join("")}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="chess-root">
      <header className="chess-topbar">
        <div className="chess-eyebrow">
          CHESS // ROOM {handoff.roomCode} // {handoff.config.mode.toUpperCase()}
        </div>
        <button className="chess-btn" onClick={onReturnToLobby}>
          Return to Lobby
        </button>
      </header>

      <div className="chess-grid">
        {/* LEFT SIDE: Game Info, Players, Move History */}
        <aside className="chess-panel chess-left">
          <div className="chess-card">
            <div className="chess-card-title">Players</div>
            {renderPlayerCard(flipped ? "w" : "b")}
            {renderPlayerCard(flipped ? "b" : "w")}
          </div>

          <div className="chess-card">
            <div className="chess-card-title">Move History</div>
            <div className="chess-history">
              {Array.from({ length: Math.ceil((match?.history.length ?? 0) / 2) }, (_, i) => {
                const wIdx = i * 2;
                const bIdx = i * 2 + 1;
                const lastIdx = (match?.history.length ?? 0) - 1;
                return (
                  <React.Fragment key={i}>
                    <div className="chess-move-num">{i + 1}.</div>
                    <div className={`chess-move-cell ${wIdx === lastIdx ? "latest" : ""}`}>
                      {match?.history[wIdx]?.san ?? ""}
                    </div>
                    <div className={`chess-move-cell ${bIdx === lastIdx ? "latest" : ""}`}>
                      {match?.history[bIdx]?.san ?? ""}
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        </aside>

        {/* CENTER: 8x8 Chessboard */}
        <section className="chess-board-wrap">
          <div className="chess-board" aria-label="Chessboard">
            {Array.from({ length: 64 }, (_, idx) => {
              const vr = Math.floor(idx / 8);
              const vc = idx % 8;
              const r = flipped ? 7 - vr : vr;
              const c = flipped ? 7 - vc : vc;
              const sq = toSquare(r, c);
              const isLight = (r + c) % 2 === 0;
              const cell = board[r]?.[c] ?? null;
              const piece = cell ? { color: cell.color as ChessColor, type: cell.type as PieceSymbol } : null;

              const isSelected = selectedSq === sq;
              const isLast = match?.lastMove && (match.lastMove.from === sq || match.lastMove.to === sq);
              const isCheck = Boolean(match?.inCheck && piece?.type === "k" && piece.color === match.turn);
              const isLegal = legalTargets.has(sq);
              const canDrag = Boolean(
                match?.status === "playing" && piece && piece.color === yourColor && match.turn === yourColor
              );

              return (
                <div
                  key={sq}
                  className={[
                    "chess-sq",
                    isLight ? "light" : "dark",
                    isLast ? "last" : "",
                    isSelected ? "selected" : "",
                    isCheck ? "check" : "",
                    illegalSq === sq ? "illegal-flash" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onClick={() => handleSquareClick(sq, piece)}
                  onDragOver={(e) => {
                    if (isLegal) e.preventDefault();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragFromSq) attemptMove(dragFromSq, sq);
                    setDragFromSq(null);
                  }}
                >
                  {vc === 0 && <span className="chess-coord-r">{8 - r}</span>}
                  {vr === 7 && <span className="chess-coord-f">{FILES[c]}</span>}
                  {piece && (
                    <div
                      className="chess-piece-wrap"
                      draggable={canDrag}
                      onDragStart={() => {
                        setDragFromSq(sq);
                        setSelectedSq(sq);
                      }}
                      onDragEnd={() => setDragFromSq(null)}
                    >
                      <PieceSvg color={piece.color} type={piece.type} />
                    </div>
                  )}
                  {isLegal && <div className={piece ? "chess-ring" : "chess-dot"} />}
                </div>
              );
            })}
          </div>
        </section>

        {/* RIGHT SIDE: Status, Chess Clocks, Game Controls */}
        <aside className="chess-panel">
          <div className="chess-card">
            <div className="chess-card-title">Game Status</div>
            <strong style={{ fontSize: 16 }}>{statusText}</strong>
            <div style={{ fontSize: 12, color: "#8b949e", marginTop: 4 }}>
              {match?.status === "playing"
                ? match.clockStarted
                  ? "Clock running"
                  : "Clock starts on first move"
                : match?.resultReason ?? ""}
            </div>
          </div>

          <div className="chess-card">
            <div className="chess-card-title">Chess Clock (10:00)</div>
            {(["b", "w"] as ChessColor[]).map((color) => {
              const ms = displayClocks[color];
              const isActive = match?.status === "playing" && match.clockStarted && match.turn === color;
              return (
                <div key={color} className={`chess-clock-box ${isActive ? "active" : ""}`}>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>
                    {color === "w" ? "White" : "Black"}
                  </span>
                  <span className={`chess-clock-time ${ms <= 30_000 ? "low" : ""}`}>
                    {formatClock(ms)}
                  </span>
                </div>
              );
            })}
          </div>

          {match?.status === "playing" &&
            match.drawOfferBy &&
            match.drawOfferBy !== yourColor &&
            yourColor !== "spectator" && (
              <div className="chess-card" style={{ borderColor: "#f59e0b" }}>
                <div style={{ fontSize: 13, marginBottom: 8 }}>Opponent offered a draw.</div>
                <div className="chess-controls">
                  <button
                    className="chess-btn primary"
                    onClick={() => socket.emit("chess:draw_respond", { code: handoff.roomCode, accept: true })}
                  >
                    Accept
                  </button>
                  <button
                    className="chess-btn"
                    onClick={() => socket.emit("chess:draw_respond", { code: handoff.roomCode, accept: false })}
                  >
                    Decline
                  </button>
                </div>
              </div>
            )}

          <div className="chess-card">
            <div className="chess-card-title">Controls</div>
            <div className="chess-controls">
              <button className="chess-btn" onClick={() => setManualFlip((f) => !f)}>
                Flip Board
              </button>
              <button
                className="chess-btn"
                disabled={!match || match.status !== "playing" || yourColor === "spectator" || !match.players.b}
                onClick={() => {
                  socket.emit("chess:draw_offer", { code: handoff.roomCode });
                  showToast("Draw offer sent");
                }}
              >
                Offer Draw
              </button>
              <button
                className="chess-btn danger full"
                disabled={!match || match.status !== "playing" || yourColor === "spectator"}
                onClick={() => setConfirmResign(true)}
              >
                Resign Game
              </button>
              {match && match.status !== "playing" && yourColor !== "spectator" && match.players.b && (
                <button
                  className="chess-btn primary full"
                  onClick={() => socket.emit("chess:rematch", { code: handoff.roomCode })}
                >
                  {match.rematchVotes.length > 0
                    ? `Rematch (${match.rematchVotes.length}/2)`
                    : "Rematch (Swap Colors)"}
                </button>
              )}
            </div>
          </div>
        </aside>
      </div>

      {pendingPromo && yourColor !== "spectator" && (
        <div className="chess-modal">
          <div className="chess-modal-card">
            <strong>Choose Promotion Piece</strong>
            <div className="chess-promo-grid">
              {(["q", "r", "b", "n"] as PieceSymbol[]).map((type) => (
                <button
                  key={type}
                  className="chess-promo-btn"
                  onClick={() => {
                    socket.emit("chess:move", {
                      code: handoff.roomCode,
                      from: pendingPromo.from,
                      to: pendingPromo.to,
                      promotion: type,
                    });
                    setPendingPromo(null);
                    setSelectedSq(null);
                  }}
                >
                  <PieceSvg color={yourColor} type={type} />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {confirmResign && (
        <div className="chess-modal">
          <div className="chess-modal-card">
            <strong>Confirm Resignation</strong>
            <p style={{ fontSize: 13, color: "#8b949e", margin: "8px 0 14px" }}>
              Are you sure you want to resign? Your opponent will win.
            </p>
            <div className="chess-controls">
              <button
                className="chess-btn danger"
                onClick={() => {
                  socket.emit("chess:resign", { code: handoff.roomCode });
                  setConfirmResign(false);
                }}
              >
                Yes, Resign
              </button>
              <button className="chess-btn" onClick={() => setConfirmResign(false)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="chess-toast">{toast}</div>}
    </div>
  );
}
