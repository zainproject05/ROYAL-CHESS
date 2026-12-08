import { Chess, Move } from 'chess.js';

const PIECE_VALUES: Record<string, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

// Piece-Square Tables (from White's perspective, rank 8 down to rank 1)
const PAWN_PST = [
  0, 0, 0, 0, 0, 0, 0, 0,
  50, 50, 50, 50, 50, 50, 50, 50,
  10, 10, 20, 30, 30, 20, 10, 10,
  5, 5, 10, 25, 25, 10, 5, 5,
  0, 0, 0, 20, 20, 0, 0, 0,
  5, -5, -10, 0, 0, -10, -5, 5,
  5, 10, 10, -20, -20, 10, 10, 5,
  0, 0, 0, 0, 0, 0, 0, 0,
];

const KNIGHT_PST = [
  -50, -40, -30, -30, -30, -30, -40, -50,
  -40, -20, 0, 0, 0, 0, -20, -40,
  -30, 0, 10, 15, 15, 10, 0, -30,
  -30, 5, 15, 20, 20, 15, 5, -30,
  -30, 0, 15, 20, 20, 15, 0, -30,
  -30, 5, 10, 15, 15, 10, 5, -30,
  -40, -20, 0, 5, 5, 0, -20, -40,
  -50, -40, -30, -30, -30, -30, -40, -50,
];

const BISHOP_PST = [
  -20, -10, -10, -10, -10, -10, -10, -20,
  -10, 0, 0, 0, 0, 0, 0, -10,
  -10, 0, 5, 10, 10, 5, 0, -10,
  -10, 5, 5, 10, 10, 5, 5, -10,
  -10, 0, 10, 10, 10, 10, 0, -10,
  -10, 10, 10, 10, 10, 10, 10, -10,
  -10, 5, 0, 0, 0, 0, 5, -10,
  -20, -10, -10, -10, -10, -10, -10, -20,
];

const ROOK_PST = [
  0, 0, 0, 0, 0, 0, 0, 0,
  5, 10, 10, 10, 10, 10, 10, 5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  0, 0, 0, 5, 5, 0, 0, 0,
];

const QUEEN_PST = [
  -20, -10, -10, -5, -5, -10, -10, -20,
  -10, 0, 0, 0, 0, 0, 0, -10,
  -10, 0, 5, 5, 5, 5, 0, -10,
  -5, 0, 5, 5, 5, 5, 0, -5,
  0, 0, 5, 5, 5, 5, 0, -5,
  -10, 5, 5, 5, 5, 5, 0, -10,
  -10, 0, 5, 0, 0, 0, 0, -10,
  -20, -10, -10, -5, -5, -10, -10, -20,
];

const KING_PST = [
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -20, -30, -30, -40, -40, -30, -30, -20,
  -10, -20, -20, -20, -20, -20, -20, -10,
  20, 20, 0, 0, 0, 0, 20, 20,
  20, 30, 10, 0, 0, 10, 30, 20,
];

const PST_MAP: Record<string, number[]> = {
  p: PAWN_PST,
  n: KNIGHT_PST,
  b: BISHOP_PST,
  r: ROOK_PST,
  q: QUEEN_PST,
  k: KING_PST,
};

function evaluateBoard(chess: Chess): number {
  if (chess.isCheckmate()) {
    return chess.turn() === 'w' ? -99999 : 99999;
  }
  if (chess.isDraw() || chess.isStalemate() || chess.isInsufficientMaterial()) {
    return 0;
  }

  const board = chess.board();
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq) continue;
      const base = PIECE_VALUES[sq.type] || 0;
      const pst = PST_MAP[sq.type];
      const idx = sq.color === 'w' ? r * 8 + c : (7 - r) * 8 + c;
      const posBonus = pst ? pst[idx] : 0;
      if (sq.color === 'w') score += base + posBonus;
      else score -= base + posBonus;
    }
  }
  return score;
}

function orderMoves(moves: Move[]): Move[] {
  return moves.sort((a, b) => {
    const scoreA = (a.captured ? PIECE_VALUES[a.captured] * 10 - PIECE_VALUES[a.piece] : 0) + (a.promotion ? 800 : 0);
    const scoreB = (b.captured ? PIECE_VALUES[b.captured] * 10 - PIECE_VALUES[b.piece] : 0) + (b.promotion ? 800 : 0);
    return scoreB - scoreA;
  });
}

function quiescence(chess: Chess, alpha: number, beta: number, colorSign: number, depth = 0): number {
  const standPat = colorSign * evaluateBoard(chess);
  if (standPat >= beta) return beta;
  if (alpha < standPat) alpha = standPat;
  if (depth >= 2) return alpha;

  const captures = orderMoves(chess.moves({ verbose: true }).filter((m) => Boolean(m.captured)));
  for (const move of captures) {
    chess.move(move);
    const score = -quiescence(chess, -beta, -alpha, -colorSign, depth + 1);
    chess.undo();
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

function negamax(chess: Chess, depth: number, alpha: number, beta: number, colorSign: number): number {
  if (depth === 0 || chess.isGameOver()) {
    return quiescence(chess, alpha, beta, colorSign);
  }
  const moves = orderMoves(chess.moves({ verbose: true }));
  let best = -Infinity;
  for (const move of moves) {
    chess.move(move);
    const val = -negamax(chess, depth - 1, -beta, -alpha, -colorSign);
    chess.undo();
    if (val > best) best = val;
    if (val > alpha) alpha = val;
    if (alpha >= beta) break;
  }
  return best;
}

function findBestMove(fen: string, depth: number, randomness: number) {
  const chess = new Chess(fen);
  const moves = orderMoves(chess.moves({ verbose: true }));
  if (moves.length === 0) return { bestMove: null, evalCp: evaluateBoard(chess) };

  const colorSign = chess.turn() === 'w' ? 1 : -1;
  const scored: { move: Move; score: number }[] = [];

  for (const move of moves) {
    chess.move(move);
    const val = -negamax(chess, Math.max(0, depth - 1), -100000, 100000, -colorSign);
    chess.undo();
    const jitter = randomness > 0 ? (Math.random() - 0.5) * randomness * 300 : 0;
    scored.push({ move, score: val + jitter });
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored[0];
  const whiteEvalCp = colorSign * top.score;

  return {
    bestMove: {
      from: top.move.from,
      to: top.move.to,
      promotion: top.move.promotion as 'q' | 'r' | 'b' | 'n' | undefined,
      san: top.move.san,
    },
    evalCp: Math.round(whiteEvalCp),
  };
}

self.onmessage = (event: MessageEvent<{ requestId: string; fen: string; depth: number; randomness: number }>) => {
  const { requestId, fen, depth, randomness } = event.data;
  try {
    const result = findBestMove(fen, depth, randomness);
    self.postMessage({ requestId, ...result });
  } catch (err) {
    self.postMessage({ requestId, bestMove: null, evalCp: 0, error: String(err) });
  }
};
