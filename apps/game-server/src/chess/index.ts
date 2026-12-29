import { Chess, type Color, type Move, type Square } from 'chess.js';
import type { Handoff, Input, Simulation } from '../contracts.js';

type Outcome = 'playing' | 'white' | 'black' | 'draw';
const winner = (side: Color) => side === 'w' ? 'white' : 'black';
const other = (side: Color): Color => side === 'w' ? 'b' : 'w';

// A timeout can be drawn even when the full board is not a material draw.
export function hasMatingMaterial(chess: Chess, side: Color) {
  const pieces = chess.board().flat().filter(piece => piece !== null);
  const own = pieces.filter(piece => piece.color === side && piece.type !== 'k');
  const opponent = pieces.filter(piece => piece.color !== side && piece.type !== 'k');
  if (!own.length) return false;
  if (own.some(piece => ['p','r','q'].includes(piece.type))) return true;
  if (own.length === 1 && own[0]?.type === 'n') return opponent.some(piece => piece.type !== 'q');
  if (own.every(piece => piece.type === 'b')) {
    const bishops = pieces.filter(piece => piece.type === 'b');
    const shades = new Set(bishops.map(piece => (piece.square.charCodeAt(0) + Number(piece.square[1])) % 2));
    return shades.size > 1 || opponent.some(piece => piece.type === 'p' || piece.type === 'n');
  }
  return true;
}

export class ChessSimulation implements Simulation {
  readonly gameId = 'chess';
  readonly tickRate = 4;
  readonly snapshotRate = 0;
  readonly chess: Chess;
  private outcome: Outcome = 'playing';
  private reason = '';
  private lastClockAt: number;
  private startedAt: number | null = null;
  private endedAt: number | null = null;
  private readonly remaining: Record<Color, number>;
  private readonly connected = new Set<string>();
  private readonly history: Move[] = [];
  private offeredBy: string | null = null;
  readonly initialSeconds: number;

  constructor(private readonly handoff: Handoff, private readonly now = () => performance.now(), chess = new Chess()) {
    if (handoff.players.length !== 2) throw new Error('CHESS_REQUIRES_TWO_PLAYERS');
    this.initialSeconds = handoff.config.clockSeconds ?? (handoff.config.mode === 'rapid' ? 600 : 180);
    this.remaining = { w: this.initialSeconds * 1000, b: this.initialSeconds * 1000 };
    this.chess = chess;
    this.lastClockAt = now();
  }

  addPlayer(id: string) {
    this.connected.add(id);
    if (this.connected.size === 2 && this.startedAt === null) this.lastClockAt = this.startedAt = this.now();
  }
  removePlayer(id: string) { this.connected.delete(id); }
  private color(id: string): Color | undefined {
    if (id === this.handoff.players[0]?.id) return 'w';
    if (id === this.handoff.players[1]?.id) return 'b';
  }
  private finish(outcome: Outcome, reason: string) {
    this.outcome = outcome;
    this.reason = reason;
    this.endedAt = this.now();
    this.offeredBy = null;
  }
  private clock() {
    if (this.outcome !== 'playing' || this.startedAt === null) return;
    const now = this.now(), turn = this.chess.turn();
    this.remaining[turn] = Math.max(0, this.remaining[turn] - Math.max(0, now - this.lastClockAt));
    this.lastClockAt = now;
    if (this.remaining[turn] > 0) return;
    const opponent = other(turn);
    if (hasMatingMaterial(this.chess, opponent)) this.finish(winner(opponent), 'clock');
    else this.finish('draw', 'timeout_insufficient_material');
  }
  input(id: string, input: Input) {
    const color = this.color(id);
    if (!color || this.outcome !== 'playing') return;
    this.clock();
    if (this.outcome !== 'playing') return;
    if (input.resign === true) {
      const opponent = other(color);
      this.finish(hasMatingMaterial(this.chess, opponent) ? winner(opponent) : 'draw', 'resignation');
      return;
    }
    if (input.offerDraw === true) {
      if (!this.offeredBy) this.offeredBy = id;
      return;
    }
    if (input.acceptDraw === true || input.declineDraw === true) {
      if (!this.offeredBy || this.offeredBy === id) return;
      if (input.acceptDraw) this.finish('draw', 'agreement');
      else this.offeredBy = null;
      return;
    }
    if (this.startedAt === null || color !== this.chess.turn()) return;
    if (typeof input.from !== 'string' || typeof input.to !== 'string' ||
      !/^[a-h][1-8]$/.test(input.from) || !/^[a-h][1-8]$/.test(input.to)) return;
    if (input.promotion !== undefined && !/^[qrbn]$/.test(input.promotion)) return;
    let move: Move;
    try { move = this.chess.move({ from: input.from as Square, to: input.to as Square, promotion: input.promotion }); }
    catch { return; }
    this.history.push(move);
    if (this.offeredBy !== id) this.offeredBy = null;
    if (this.chess.isCheckmate()) this.finish(winner(color), 'checkmate');
    else if (this.chess.isStalemate()) this.finish('draw', 'stalemate');
    else if (this.chess.isInsufficientMaterial()) this.finish('draw', 'insufficient_material');
    else if (this.chess.isThreefoldRepetition()) this.finish('draw', 'repetition');
    else if (this.chess.isDrawByFiftyMoves()) this.finish('draw', 'fifty_moves');
  }
  tick(_dt: number) { this.clock(); }
  snapshot(id: string) {
    const turn = this.chess.turn();
    const connected = this.handoff.players.map(player => this.connected.has(player.id));
    return {
      gameId: this.gameId, fen: this.chess.fen(), turn, check: this.chess.isCheck(),
      moves: this.history.map(move => move.san),
      history: this.history.map(({ from,to,san,before,after,captured,color,promotion,piece }) => ({ from,to,san,before,after,captured,color,promotion,piece })),
      legalMoves: this.startedAt !== null && this.outcome === 'playing' && this.color(id) === turn
        ? this.chess.moves({ verbose: true }).map(({ from,to,captured,promotion }) => ({ from,to,captured,promotion })) : [],
      whiteId: this.handoff.players[0]!.id, blackId: this.handoff.players[1]!.id,
      whiteSeconds: Math.ceil(this.remaining.w / 1000), blackSeconds: Math.ceil(this.remaining.b / 1000),
      whiteMs: this.remaining.w, blackMs: this.remaining.b, clockRunning: this.startedAt !== null && this.outcome === 'playing',
      connected, initialSeconds: this.initialSeconds,
      elapsedMs: this.startedAt === null ? 0 : (this.endedAt ?? this.now()) - this.startedAt,
      outcome: this.outcome, reason: this.reason, drawOfferedBy: this.offeredBy
    };
  }
  result() {
    return this.handoff.players.map((player,index) => {
      const win = this.outcome === (index === 0 ? 'white' : 'black');
      const draw = this.outcome === 'draw';
      return { userId:player.id, score:win ? 1 : draw ? .5 : 0, rank:win || draw ? 1 : 2, winner:win };
    });
  }
  finished() { return this.outcome !== 'playing'; }
}
