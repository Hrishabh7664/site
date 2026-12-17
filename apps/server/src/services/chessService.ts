import { Chess, type PieceSymbol } from "chess.js";
import type { Server, Socket } from "socket.io";
import { redis } from "../db/clients.js";
import { getRoom, type Handoff, type PlayerSummary } from "./roomService.js";

export type ChessColor = "w" | "b";
export type ChessStatus = "playing" | "checkmate" | "stalemate" | "draw" | "resigned" | "timeout";

export interface ChessPlayerInfo extends PlayerSummary {
  color: ChessColor;
  connected: boolean;
}

export interface ChessMoveRecord {
  san: string;
  from: string;
  to: string;
  color: ChessColor;
  piece: PieceSymbol;
  captured?: PieceSymbol;
  promotion?: PieceSymbol;
}

export interface ChessMatchState {
  roomCode: string;
  mode: string;
  fen: string;
  turn: ChessColor;
  status: ChessStatus;
  winner: ChessColor | null;
  resultReason: string | null;
  inCheck: boolean;
  lastMove: { from: string; to: string } | null;
  history: ChessMoveRecord[];
  captured: { w: PieceSymbol[]; b: PieceSymbol[] };
  players: {
    w: ChessPlayerInfo;
    b: ChessPlayerInfo | null;
  };
  clocksMs: { w: number; b: number };
  clockStarted: boolean;
  lastMoveAt: number | null;
  serverNow: number;
  drawOfferBy: ChessColor | null;
  rematchVotes: ChessColor[];
  updatedAt: number;
}

const DEFAULT_CLOCK_MS = 10 * 60 * 1000; // 10 minutes per player
const CHESS_TTL_SEC = 3600;
const chessKey = (code: string) => `chess:${code.toUpperCase()}`;
const userChessKey = (userId: string) => `userChess:${userId}`;
const ACTIVE_CHESS_SET = "chess:active_rooms";

const roomLocks = new Map<string, Promise<unknown>>();
function withRoomLock<T>(code: string, fn: () => Promise<T>): Promise<T> {
  const k = code.toUpperCase();
  const prev = roomLocks.get(k) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  roomLocks.set(
    k,
    next.catch(() => undefined)
  );
  return next;
}

async function loadMatch(code: string): Promise<ChessMatchState | null> {
  const raw = await redis.get(chessKey(code));
  return raw ? (JSON.parse(raw) as ChessMatchState) : null;
}

async function saveMatch(match: ChessMatchState): Promise<void> {
  const now = Date.now();
  match.updatedAt = now;
  match.serverNow = now;
  const tx = redis
    .multi()
    .set(chessKey(match.roomCode), JSON.stringify(match), "EX", CHESS_TTL_SEC)
    .set(userChessKey(match.players.w.id), match.roomCode, "EX", CHESS_TTL_SEC);
  if (match.players.b) {
    tx.set(userChessKey(match.players.b.id), match.roomCode, "EX", CHESS_TTL_SEC);
  }
  if (match.status === "playing" && match.clockStarted) {
    tx.sadd(ACTIVE_CHESS_SET, match.roomCode);
  } else {
    tx.srem(ACTIVE_CHESS_SET, match.roomCode);
  }
  await tx.exec();
}

function getPlayerColor(match: ChessMatchState, userId: string): ChessColor {
  if (match.players.w.id === userId) return "w";
  if (match.players.b?.id === userId) return "b";
  throw new Error("NOT_IN_CHESS_MATCH");
}

function buildInitialMatch(
  roomCode: string,
  mode: string,
  host: PlayerSummary,
  guest: PlayerSummary | null,
  hostConnected = true,
  guestConnected = true
): ChessMatchState {
  const chess = new Chess();
  const now = Date.now();
  return {
    roomCode: roomCode.toUpperCase(),
    mode,
    fen: chess.fen(),
    turn: "w",
    status: "playing",
    winner: null,
    resultReason: null,
    inCheck: false,
    lastMove: null,
    history: [],
    captured: { w: [], b: [] },
    players: {
      w: { ...host, color: "w", connected: hostConnected },
      b: guest ? { ...guest, color: "b", connected: guestConnected } : null,
    },
    clocksMs: { w: DEFAULT_CLOCK_MS, b: DEFAULT_CLOCK_MS },
    clockStarted: false,
    lastMoveAt: null,
    serverNow: now,
    drawOfferBy: null,
    rematchVotes: [],
    updatedAt: now,
  };
}

export async function initMatchFromHandoff(handoff: Handoff): Promise<ChessMatchState | null> {
  if (handoff.gameId !== "chess") return null;
  return withRoomLock(handoff.roomCode, async () => {
    const host = handoff.players.find((p) => p.id === handoff.hostId) ?? handoff.players[0]!;
    const guest = handoff.players.find((p) => p.id !== host.id) ?? null;
    const match = buildInitialMatch(handoff.roomCode, handoff.config.mode, host, guest, true, true);
    await saveMatch(match);
    return match;
  });
}

export async function joinOrRestoreChessMatch(
  codeInput: string,
  user: PlayerSummary
): Promise<ChessMatchState> {
  const code = codeInput.toUpperCase();
  return withRoomLock(code, async () => {
    let match = await loadMatch(code);

    if (!match) {
      const room = await getRoom(code);
      if (!room || room.gameId !== "chess") {
        throw new Error("CHESS_MATCH_NOT_FOUND");
      }
      if (!room.players.some((p) => p.id === user.id)) {
        throw new Error("NOT_IN_CHESS_MATCH");
      }
      const host = room.players.find((p) => p.id === room.hostId) ?? room.players[0]!;
      const guest = room.players.find((p) => p.id !== host.id) ?? null;
      match = buildInitialMatch(
        code,
        room.mode,
        host,
        guest,
        host.id === user.id,
        guest ? guest.id === user.id : false
      );
      await saveMatch(match);
      return match;
    }

    if (match.players.w.id === user.id) {
      match.players.w.connected = true;
    } else if (match.players.b?.id === user.id) {
      match.players.b.connected = true;
    } else {
      throw new Error("NOT_IN_CHESS_MATCH");
    }

    await saveMatch(match);
    return match;
  });
}

export async function makeChessMove(
  codeInput: string,
  userId: string,
  from: string,
  to: string,
  promotion?: string
): Promise<ChessMatchState> {
  const code = codeInput.toUpperCase();
  return withRoomLock(code, async () => {
    const match = await loadMatch(code);
    if (!match) throw new Error("CHESS_MATCH_NOT_FOUND");
    if (match.status !== "playing") throw new Error("CHESS_GAME_OVER");

    const playerColor = getPlayerColor(match, userId);
    if (match.turn !== playerColor) {
      throw new Error("NOT_YOUR_TURN");
    }

    const now = Date.now();
    // Deduct elapsed time if clock was already running
    if (match.clockStarted && match.lastMoveAt !== null) {
      const elapsed = Math.max(0, now - match.lastMoveAt);
      match.clocksMs[playerColor] = Math.max(0, match.clocksMs[playerColor] - elapsed);
      if (match.clocksMs[playerColor] === 0) {
        match.status = "timeout";
        match.winner = playerColor === "w" ? "b" : "w";
        match.resultReason = `${playerColor === "w" ? "White" : "Black"} ran out of time`;
        match.lastMoveAt = null;
        await saveMatch(match);
        return match;
      }
    }

    const chess = new Chess(match.fen);
    let moveResult;
    try {
      moveResult = chess.move({
        from,
        to,
        promotion: (promotion as PieceSymbol | undefined) ?? "q",
      });
    } catch {
      throw new Error("ILLEGAL_MOVE");
    }
    if (!moveResult) {
      throw new Error("ILLEGAL_MOVE");
    }

    match.fen = chess.fen();
    match.turn = chess.turn();
    match.inCheck = chess.inCheck();
    match.lastMove = { from: moveResult.from, to: moveResult.to };
    match.drawOfferBy = null;

    // Start clock on the very first move, and switch timestamp on every move
    if (!match.clockStarted) {
      match.clockStarted = true;
    }
    match.lastMoveAt = now;

    match.history.push({
      san: moveResult.san,
      from: moveResult.from,
      to: moveResult.to,
      color: moveResult.color,
      piece: moveResult.piece,
      captured: moveResult.captured,
      promotion: moveResult.promotion,
    });

    if (moveResult.captured) {
      match.captured[moveResult.color].push(moveResult.captured);
    }

    if (chess.isCheckmate()) {
      match.status = "checkmate";
      match.winner = moveResult.color;
      match.resultReason = "Checkmate";
      match.lastMoveAt = null;
    } else if (chess.isStalemate()) {
      match.status = "stalemate";
      match.winner = null;
      match.resultReason = "Stalemate";
      match.lastMoveAt = null;
    } else if (chess.isInsufficientMaterial()) {
      match.status = "draw";
      match.winner = null;
      match.resultReason = "Insufficient material";
      match.lastMoveAt = null;
    } else if (chess.isThreefoldRepetition()) {
      match.status = "draw";
      match.winner = null;
      match.resultReason = "Threefold repetition";
      match.lastMoveAt = null;
    } else if (chess.isDraw()) {
      match.status = "draw";
      match.winner = null;
      match.resultReason = "50-move rule";
      match.lastMoveAt = null;
    }

    await saveMatch(match);
    return match;
  });
}

export async function resignChessMatch(codeInput: string, userId: string): Promise<ChessMatchState> {
  const code = codeInput.toUpperCase();
  return withRoomLock(code, async () => {
    const match = await loadMatch(code);
    if (!match) throw new Error("CHESS_MATCH_NOT_FOUND");
    if (match.status !== "playing") throw new Error("CHESS_GAME_OVER");

    const color = getPlayerColor(match, userId);
    match.status = "resigned";
    match.winner = color === "w" ? "b" : "w";
    match.resultReason = `${color === "w" ? "White" : "Black"} resigned`;
    match.drawOfferBy = null;
    match.lastMoveAt = null;

    await saveMatch(match);
    return match;
  });
}

export async function offerChessDraw(codeInput: string, userId: string): Promise<ChessMatchState> {
  const code = codeInput.toUpperCase();
  return withRoomLock(code, async () => {
    const match = await loadMatch(code);
    if (!match) throw new Error("CHESS_MATCH_NOT_FOUND");
    if (match.status !== "playing") throw new Error("CHESS_GAME_OVER");

    const color = getPlayerColor(match, userId);
    match.drawOfferBy = color;
    await saveMatch(match);
    return match;
  });
}

export async function respondChessDraw(
  codeInput: string,
  userId: string,
  accept: boolean
): Promise<ChessMatchState> {
  const code = codeInput.toUpperCase();
  return withRoomLock(code, async () => {
    const match = await loadMatch(code);
    if (!match) throw new Error("CHESS_MATCH_NOT_FOUND");
    if (match.status !== "playing" || !match.drawOfferBy) throw new Error("NO_DRAW_OFFER");

    const color = getPlayerColor(match, userId);
    if (match.drawOfferBy === color) throw new Error("CANNOT_RESPOND_OWN_OFFER");

    if (accept) {
      match.status = "draw";
      match.winner = null;
      match.resultReason = "Draw by agreement";
      match.lastMoveAt = null;
    }
    match.drawOfferBy = null;

    await saveMatch(match);
    return match;
  });
}

export async function voteChessRematch(codeInput: string, userId: string): Promise<ChessMatchState> {
  const code = codeInput.toUpperCase();
  return withRoomLock(code, async () => {
    const match = await loadMatch(code);
    if (!match) throw new Error("CHESS_MATCH_NOT_FOUND");
    if (match.status === "playing") throw new Error("GAME_NOT_OVER");

    const color = getPlayerColor(match, userId);
    if (!match.rematchVotes.includes(color)) {
      match.rematchVotes.push(color);
    }

    if (match.rematchVotes.includes("w") && match.rematchVotes.includes("b") && match.players.b) {
      const oldW = match.players.w;
      const oldB = match.players.b;
      const next = buildInitialMatch(
        match.roomCode,
        match.mode,
        oldB,
        oldW,
        oldB.connected,
        oldW.connected
      );
      await saveMatch(next);
      return next;
    }

    await saveMatch(match);
    return match;
  });
}

export async function handleChessDisconnect(io: Server, userId: string): Promise<void> {
  const code = await redis.get(userChessKey(userId));
  if (!code) return;

  await withRoomLock(code, async () => {
    const match = await loadMatch(code);
    if (!match) return;
    if (match.players.w.id === userId) {
      match.players.w.connected = false;
    } else if (match.players.b?.id === userId) {
      match.players.b.connected = false;
    } else {
      return;
    }
    await saveMatch(match);
    io.to(`chess:${match.roomCode}`).emit("chess:state", match);
  });
}

export function startChessClockTicker(io: Server): NodeJS.Timeout {
  const timer = setInterval(async () => {
    try {
      const codes = await redis.smembers(ACTIVE_CHESS_SET);
      const now = Date.now();
      for (const code of codes) {
        await withRoomLock(code, async () => {
          const match = await loadMatch(code);
          if (!match || match.status !== "playing" || !match.clockStarted || match.lastMoveAt === null) {
            await redis.srem(ACTIVE_CHESS_SET, code);
            return;
          }
          const elapsed = Math.max(0, now - match.lastMoveAt);
          const remaining = Math.max(0, match.clocksMs[match.turn] - elapsed);
          if (remaining === 0) {
            match.clocksMs[match.turn] = 0;
            match.status = "timeout";
            match.winner = match.turn === "w" ? "b" : "w";
            match.resultReason = `${match.turn === "w" ? "White" : "Black"} ran out of time`;
            match.lastMoveAt = null;
            await saveMatch(match);
            io.to(`chess:${match.roomCode}`).emit("chess:state", match);
          }
        });
      }
    } catch {
      // Ignore transient Redis errors during tick
    }
  }, 1000);
  timer.unref();
  return timer;
}

export function registerChessHandlers(io: Server, socket: Socket, user: PlayerSummary): void {
  const emitError = (err: unknown) => {
    const code = err instanceof Error ? err.message : "CHESS_ERROR";
    const messages: Record<string, string> = {
      CHESS_MATCH_NOT_FOUND: "Chess match not found.",
      NOT_IN_CHESS_MATCH: "You are not a player in this chess match.",
      CHESS_GAME_OVER: "The chess match is already over.",
      NOT_YOUR_TURN: "It is not your turn.",
      ILLEGAL_MOVE: "Illegal chess move.",
      NO_DRAW_OFFER: "No active draw offer.",
      CANNOT_RESPOND_OWN_OFFER: "You cannot accept your own draw offer.",
      GAME_NOT_OVER: "Game is still in progress.",
    };
    socket.emit("chess:error", { code, message: messages[code] ?? "Chess action failed." });
  };

  socket.on("chess:join", async ({ code }: { code: string }) => {
    try {
      const match = await joinOrRestoreChessMatch(String(code), user);
      socket.join(`chess:${match.roomCode}`);
      io.to(`chess:${match.roomCode}`).emit("chess:state", match);
    } catch (err) {
      emitError(err);
    }
  });

  socket.on(
    "chess:move",
    async ({ code, from, to, promotion }: { code: string; from: string; to: string; promotion?: string }) => {
      try {
        const match = await makeChessMove(String(code), user.id, from, to, promotion);
        io.to(`chess:${match.roomCode}`).emit("chess:state", match);
      } catch (err) {
        emitError(err);
      }
    }
  );

  socket.on("chess:resign", async ({ code }: { code: string }) => {
    try {
      const match = await resignChessMatch(String(code), user.id);
      io.to(`chess:${match.roomCode}`).emit("chess:state", match);
    } catch (err) {
      emitError(err);
    }
  });

  socket.on("chess:draw_offer", async ({ code }: { code: string }) => {
    try {
      const match = await offerChessDraw(String(code), user.id);
      io.to(`chess:${match.roomCode}`).emit("chess:state", match);
    } catch (err) {
      emitError(err);
    }
  });

  socket.on("chess:draw_respond", async ({ code, accept }: { code: string; accept: boolean }) => {
    try {
      const match = await respondChessDraw(String(code), user.id, Boolean(accept));
      io.to(`chess:${match.roomCode}`).emit("chess:state", match);
    } catch (err) {
      emitError(err);
    }
  });

  socket.on("chess:rematch", async ({ code }: { code: string }) => {
    try {
      const match = await voteChessRematch(String(code), user.id);
      io.to(`chess:${match.roomCode}`).emit("chess:state", match);
    } catch (err) {
      emitError(err);
    }
  });
}
