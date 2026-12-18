function createPieceSvg(color, type) {
  const shade = color === "w" ? "l" : "d";
  const label = `${color === "w" ? "White" : "Black"} ${type}`;
  return `<img class="piece-svg" src="asset/Chess_${type}${shade}t45.svg" alt="${label}" draggable="false" />`;
}

const boardEl = document.getElementById("board");
const statusEl = document.getElementById("statusText");
const resetBtn = document.getElementById("resetBtn");

let board = [];
let turn = "w";
let selected = null;
let legalMoves = [];
let gameOver = false;

// Backend multiplayer session config (null = local mode)
let backendSession = null; // { socket, roomCode, myColor, opponentId }

function initGame(emitSync = false) {
  board = Array.from({ length: 8 }, () => Array(8).fill(null));
  const back = ["r", "n", "b", "q", "k", "b", "n", "r"];

  for (let c = 0; c < 8; c++) {
    board[0][c] = { color: "b", type: back[c], moved: false };
    board[1][c] = { color: "b", type: "p", moved: false };
    board[6][c] = { color: "w", type: "p", moved: false };
    board[7][c] = { color: "w", type: back[c], moved: false };
  }

  turn = "w";
  selected = null;
  legalMoves = [];
  gameOver = false;

  if (emitSync && backendSession) {
    sendSignal({ kind: "reset" });
  }
  render();
}

function sendSignal(signal) {
  if (!backendSession || !backendSession.opponentId) return;
  backendSession.socket.emit("rtc:signal", {
    code: backendSession.roomCode,
    targetUserId: backendSession.opponentId,
    signal,
  });
}

// Integrate with existing CampusVerse backend (room:subscribe + rtc:signal)
window.initChessWithBackend = function ({ socket, roomCode, currentUserId, hostId, players }) {
  const myColor = currentUserId === hostId ? "w" : "b";
  const opponent = (players || []).find((p) => p.id !== currentUserId) || null;

  backendSession = {
    socket,
    roomCode,
    myColor,
    opponentId: opponent ? opponent.id : null,
  };

  socket.emit("room:subscribe", { code: roomCode });

  socket.off("rtc:signal");
  socket.on("rtc:signal", ({ fromUserId, signal }) => {
    if (!backendSession || fromUserId !== backendSession.opponentId || !signal) return;
    if (signal.kind === "move") {
      const { fromR, fromC, move } = signal;
      const valid = getLegalMoves(board, fromR, fromC).find((m) => m.r === move.r && m.c === move.c);
      if (valid) {
        board = applyMove(board, fromR, fromC, valid);
        turn = turn === "w" ? "b" : "w";
        selected = null;
        legalMoves = [];
        render();
      }
    } else if (signal.kind === "reset") {
      initGame(false);
    }
  });

  initGame(false);
};

function inBounds(r, c) {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

function cloneBoard(b) {
  return b.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

function findKing(b, color) {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (b[r][c]?.color === color && b[r][c]?.type === "k") return { r, c };
    }
  }
  return null;
}

function getPseudoMoves(b, r, c, includeCastle = true) {
  const piece = b[r][c];
  if (!piece) return [];
  const moves = [];
  const opp = piece.color === "w" ? "b" : "w";

  if (piece.type === "p") {
    const dir = piece.color === "w" ? -1 : 1;
    const startRow = piece.color === "w" ? 6 : 1;
    if (inBounds(r + dir, c) && !b[r + dir][c]) {
      moves.push({ r: r + dir, c });
      if (r === startRow && !b[r + dir * 2][c]) {
        moves.push({ r: r + dir * 2, c });
      }
    }
    for (const dc of [-1, 1]) {
      const nr = r + dir;
      const nc = c + dc;
      if (inBounds(nr, nc) && b[nr][nc]?.color === opp) {
        moves.push({ r: nr, c: nc });
      }
    }
  } else if (piece.type === "n") {
    const jumps = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
    for (const [dr, dc] of jumps) {
      const nr = r + dr;
      const nc = c + dc;
      if (inBounds(nr, nc) && b[nr][nc]?.color !== piece.color) moves.push({ r: nr, c: nc });
    }
  } else if (piece.type === "b" || piece.type === "r" || piece.type === "q") {
    const dirs = [];
    if (piece.type !== "r") dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
    if (piece.type !== "b") dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
    for (const [dr, dc] of dirs) {
      let nr = r + dr;
      let nc = c + dc;
      while (inBounds(nr, nc)) {
        if (!b[nr][nc]) {
          moves.push({ r: nr, c: nc });
        } else {
          if (b[nr][nc].color === opp) moves.push({ r: nr, c: nc });
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
  } else if (piece.type === "k") {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (inBounds(nr, nc) && b[nr][nc]?.color !== piece.color) moves.push({ r: nr, c: nc });
      }
    }
    if (includeCastle && !piece.moved && !isInCheck(b, piece.color)) {
      if (!b[r][5] && !b[r][6] && b[r][7]?.type === "r" && !b[r][7].moved) {
        if (!isSquareAttacked(b, r, 5, opp) && !isSquareAttacked(b, r, 6, opp)) {
          moves.push({ r, c: 6, castle: "k" });
        }
      }
      if (!b[r][3] && !b[r][2] && !b[r][1] && b[r][0]?.type === "r" && !b[r][0].moved) {
        if (!isSquareAttacked(b, r, 3, opp) && !isSquareAttacked(b, r, 2, opp)) {
          moves.push({ r, c: 2, castle: "q" });
        }
      }
    }
  }
  return moves;
}

function isSquareAttacked(b, r, c, byColor) {
  for (let rr = 0; rr < 8; rr++) {
    for (let cc = 0; cc < 8; cc++) {
      if (b[rr][cc]?.color === byColor) {
        const moves = getPseudoMoves(b, rr, cc, false);
        if (moves.some((m) => m.r === r && m.c === c)) return true;
      }
    }
  }
  return false;
}

function isInCheck(b, color) {
  const king = findKing(b, color);
  if (!king) return false;
  return isSquareAttacked(b, king.r, king.c, color === "w" ? "b" : "w");
}

function applyMove(b, fromR, fromC, move) {
  const next = cloneBoard(b);
  const piece = next[fromR][fromC];
  piece.moved = true;
  next[fromR][fromC] = null;

  if (move.castle === "k") {
    next[fromR][5] = next[fromR][7];
    next[fromR][5].moved = true;
    next[fromR][7] = null;
  } else if (move.castle === "q") {
    next[fromR][3] = next[fromR][0];
    next[fromR][3].moved = true;
    next[fromR][0] = null;
  }

  if (piece.type === "p" && (move.r === 0 || move.r === 7)) {
    piece.type = "q"; // Auto-promote pawn to Queen
  }

  next[move.r][move.c] = piece;
  return next;
}

function getLegalMoves(b, r, c) {
  const piece = b[r][c];
  if (!piece) return [];
  return getPseudoMoves(b, r, c).filter((m) => {
    const next = applyMove(b, r, c, m);
    return !isInCheck(next, piece.color);
  });
}

function hasAnyLegalMove(b, color) {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (b[r][c]?.color === color && getLegalMoves(b, r, c).length > 0) return true;
    }
  }
  return false;
}

function onSquareClick(r, c) {
  if (gameOver) return;
  if (backendSession && turn !== backendSession.myColor) return;

  const move = legalMoves.find((m) => m.r === r && m.c === c);
  if (selected && move) {
    const fromR = selected.r;
    const fromC = selected.c;
    board = applyMove(board, fromR, fromC, move);
    turn = turn === "w" ? "b" : "w";
    selected = null;
    legalMoves = [];
    sendSignal({ kind: "move", fromR, fromC, move });
    render();
    return;
  }

  const piece = board[r][c];
  const allowedColor = backendSession ? backendSession.myColor : turn;
  if (piece && piece.color === turn && piece.color === allowedColor) {
    selected = { r, c };
    legalMoves = getLegalMoves(board, r, c);
  } else {
    selected = null;
    legalMoves = [];
  }
  render();
}

function render() {
  boardEl.innerHTML = "";
  const check = isInCheck(board, turn);
  const canMove = hasAnyLegalMove(board, turn);
  const kingPos = check ? findKing(board, turn) : null;
  const flipped = backendSession?.myColor === "b";

  if (!canMove) {
    gameOver = true;
    statusEl.textContent = check
      ? `Checkmate! ${turn === "w" ? "Black" : "White"} Wins!`
      : "Stalemate! Draw.";
  } else if (backendSession) {
    const turnText = turn === backendSession.myColor ? "Your Turn" : "Opponent's Turn";
    statusEl.textContent = `${turnText} (${turn === "w" ? "White" : "Black"})${check ? " - Check!" : ""}`;
  } else {
    statusEl.textContent = `${turn === "w" ? "White" : "Black"}'s Turn${check ? " (Check!)" : ""}`;
  }

  for (let vr = 0; vr < 8; vr++) {
    for (let vc = 0; vc < 8; vc++) {
      const r = flipped ? 7 - vr : vr;
      const c = flipped ? 7 - vc : vc;
      const sq = document.createElement("div");
      const isLight = (r + c) % 2 === 0;
      sq.className = `square ${isLight ? "light" : "dark"}`;

      if (selected && selected.r === r && selected.c === c) sq.classList.add("selected");
      if (kingPos && kingPos.r === r && kingPos.c === c) sq.classList.add("check");

      const piece = board[r][c];
      if (legalMoves.some((m) => m.r === r && m.c === c)) {
        sq.classList.add(piece ? "capture" : "legal");
      }

      if (piece) {
        sq.innerHTML = createPieceSvg(piece.color, piece.type);
      }

      sq.addEventListener("click", () => onSquareClick(r, c));
      boardEl.appendChild(sq);
    }
  }
}

resetBtn.addEventListener("click", () => initGame(true));
initGame(false);
