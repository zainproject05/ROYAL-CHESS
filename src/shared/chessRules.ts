import { Chess } from 'chess.js';
import type { GameMode, PieceColor, PlayerSlot, ServerGameState, TimeCategory, WinnerSide } from './chessTypes';

export const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export function normalizePositionKey(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

export function createInitialGameState(params: {
  id: string;
  roomCode?: string;
  mode: GameMode;
  category: TimeCategory;
  timeControlId: string;
  initialMs: number;
  incrementMs: number;
  white: PlayerSlot;
  black: PlayerSlot;
  allowSpectators?: boolean;
  nowMs?: number;
  stakePoints?: number;
  aiAssistedConsent?: { white: boolean; black: boolean };
}): ServerGameState {
  const nowMs = params.nowMs ?? Date.now();
  return {
    id: params.id,
    roomCode: params.roomCode,
    mode: params.mode,
    category: params.category,
    timeControlId: params.timeControlId,
    initialMs: params.initialMs,
    incrementMs: params.incrementMs,
    white: params.white,
    black: params.black,
    fen: INITIAL_FEN,
    pgn: '',
    turn: 'w',
    status: 'active',
    moveSeq: 0,
    moves: [],
    fenHistory: [normalizePositionKey(INITIAL_FEN)],
    whiteRemainingMs: params.initialMs,
    blackRemainingMs: params.initialMs,
    lastMoveAtMs: nowMs,
    startedAtMs: nowMs,
    completedAtMs: null,
    winner: 'none',
    resultReason: '',
    drawOfferBy: null,
    rematchRequests: [],
    allowSpectators: params.allowSpectators ?? true,
    spectatorCount: 0,
    stakePoints: params.stakePoints ?? 0,
    aiAssistedConsent: params.aiAssistedConsent,
  };
}

export interface MoveSubmission {
  from: string;
  to: string;
  promotion?: 'q' | 'r' | 'b' | 'n';
  expectedSeq?: number;
}

export interface MoveResult {
  ok: boolean;
  error?: string;
  state: ServerGameState;
  move?: ServerGameState['moves'][number];
}

export function hasInsufficientMatingMaterial(fen: string, side: PieceColor): boolean {
  const boardPart = fen.split(' ')[0];
  let pawns = 0;
  let rooks = 0;
  let queens = 0;
  let knights = 0;
  let lightBishops = 0;
  let darkBishops = 0;

  let rank = 7;
  let file = 0;
  for (const ch of boardPart) {
    if (ch === '/') {
      rank--;
      file = 0;
      continue;
    }
    const digit = Number(ch);
    if (!Number.isNaN(digit) && digit > 0) {
      file += digit;
      continue;
    }
    const isWhite = ch === ch.toUpperCase();
    const pieceColor: PieceColor = isWhite ? 'w' : 'b';
    if (pieceColor === side) {
      const lower = ch.toLowerCase();
      if (lower === 'p') pawns++;
      else if (lower === 'r') rooks++;
      else if (lower === 'q') queens++;
      else if (lower === 'n') knights++;
      else if (lower === 'b') {
        if ((rank + file) % 2 === 0) darkBishops++;
        else lightBishops++;
      }
    }
    file++;
  }

  if (pawns > 0 || rooks > 0 || queens > 0) return false;
  const totalBishops = lightBishops + darkBishops;
  if (knights === 0 && totalBishops <= 1) return true; // K or K+B
  if (totalBishops === 0 && knights <= 1) return true; // K+N
  if (knights === 0 && (lightBishops === 0 || darkBishops === 0)) return true; // K+same-color bishops
  return false;
}

export function getHalfmoveClock(fen: string): number {
  const parts = fen.split(' ');
  const val = Number(parts[4] ?? '0');
  return Number.isFinite(val) ? val : 0;
}

export function countPositionRepetitions(fenHistory: string[], currentFen: string): number {
  const key = normalizePositionKey(currentFen);
  let count = 0;
  for (const entry of fenHistory) {
    if (entry === key) count++;
  }
  return count;
}

export function canClaimThreefoldRepetition(state: ServerGameState): boolean {
  return countPositionRepetitions(state.fenHistory, state.fen) >= 3;
}

export function canClaimFiftyMoveRule(state: ServerGameState): boolean {
  return getHalfmoveClock(state.fen) >= 100;
}

export function syncClocksAndCheckTimeout(state: ServerGameState, nowMs: number): ServerGameState {
  if (state.status !== 'active' || state.initialMs <= 0 || state.moveSeq === 0) {
    return state;
  }
  const elapsed = Math.max(0, nowMs - state.lastMoveAtMs);
  const next = { ...state };
  if (state.turn === 'w') {
    next.whiteRemainingMs = Math.max(0, state.whiteRemainingMs - elapsed);
    if (next.whiteRemainingMs <= 0) {
      const oppInsufficient = hasInsufficientMatingMaterial(state.fen, 'b');
      next.status = 'completed';
      next.completedAtMs = nowMs;
      next.winner = oppInsufficient ? 'draw' : 'b';
      next.resultReason = oppInsufficient ? 'timeout_insufficient_material' : 'timeout';
    }
  } else {
    next.blackRemainingMs = Math.max(0, state.blackRemainingMs - elapsed);
    if (next.blackRemainingMs <= 0) {
      const oppInsufficient = hasInsufficientMatingMaterial(state.fen, 'w');
      next.status = 'completed';
      next.completedAtMs = nowMs;
      next.winner = oppInsufficient ? 'draw' : 'w';
      next.resultReason = oppInsufficient ? 'timeout_insufficient_material' : 'timeout';
    }
  }
  return next;
}

export function validateAndApplyMove(
  state: ServerGameState,
  playerUid: string,
  submission: MoveSubmission,
  nowMs = Date.now()
): MoveResult {
  if (state.status !== 'active') {
    return { ok: false, error: 'Match has already ended.', state };
  }

  if (submission.expectedSeq !== undefined && submission.expectedSeq !== state.moveSeq) {
    return { ok: false, error: 'Stale game state. Synchronizing latest position.', state };
  }

  const expectedUid = state.turn === 'w' ? state.white.uid : state.black.uid;
  if (playerUid !== expectedUid) {
    return { ok: false, error: 'Not your turn or unauthorized player.', state };
  }

  // First check clock timeout before applying move (once first move has been played)
  const clockedState = syncClocksAndCheckTimeout(state, nowMs);
  if (clockedState.status !== 'active') {
    return { ok: false, error: 'Time expired.', state: clockedState };
  }

  const chess = new Chess(state.fen);
  let applied;
  try {
    applied = chess.move({
      from: submission.from,
      to: submission.to,
      promotion: submission.promotion,
    });
  } catch {
    return { ok: false, error: 'Illegal chess move.', state };
  }

  if (!applied) {
    return { ok: false, error: 'Illegal chess move.', state };
  }

  // Compute remaining clocks after legal move + increment
  let whiteRemainingMs = clockedState.whiteRemainingMs;
  let blackRemainingMs = clockedState.blackRemainingMs;
  if (state.initialMs > 0) {
    if (state.turn === 'w') {
      whiteRemainingMs = Math.max(0, whiteRemainingMs + state.incrementMs);
    } else {
      blackRemainingMs = Math.max(0, blackRemainingMs + state.incrementMs);
    }
  }

  const nextFen = chess.fen();
  const nextFenHistory = [...state.fenHistory, normalizePositionKey(nextFen)];
  const repCount = countPositionRepetitions(nextFenHistory, nextFen);
  const halfmoves = getHalfmoveClock(nextFen);

  const moveRecord: ServerGameState['moves'][number] = {
    seq: state.moveSeq + 1,
    san: applied.san,
    from: applied.from,
    to: applied.to,
    promotion: applied.promotion as 'q' | 'r' | 'b' | 'n' | undefined,
    captured: applied.captured,
    fen: nextFen,
    byColor: state.turn,
    timestampMs: nowMs,
  };

  let status: ServerGameState['status'] = 'active';
  let winner: WinnerSide = 'none';
  let resultReason = '';
  let completedAtMs: number | null = null;

  if (chess.isCheckmate()) {
    status = 'completed';
    winner = state.turn;
    resultReason = 'checkmate';
    completedAtMs = nowMs;
  } else if (chess.isStalemate()) {
    status = 'completed';
    winner = 'draw';
    resultReason = 'stalemate';
    completedAtMs = nowMs;
  } else if (chess.isInsufficientMaterial()) {
    status = 'completed';
    winner = 'draw';
    resultReason = 'insufficient_material';
    completedAtMs = nowMs;
  } else if (repCount >= 5) {
    status = 'completed';
    winner = 'draw';
    resultReason = 'fivefold_repetition';
    completedAtMs = nowMs;
  } else if (halfmoves >= 150) {
    status = 'completed';
    winner = 'draw';
    resultReason = 'seventy_five_move_rule';
    completedAtMs = nowMs;
  }

  // Reconstruct clean PGN
  const pgnMoves: string[] = [];
  const allMoves = [...state.moves, moveRecord];
  for (let i = 0; i < allMoves.length; i += 2) {
    const moveNum = Math.floor(i / 2) + 1;
    const wMove = allMoves[i]?.san ?? '';
    const bMove = allMoves[i + 1]?.san;
    pgnMoves.push(bMove ? `${moveNum}. ${wMove} ${bMove}` : `${moveNum}. ${wMove}`);
  }

  const nextState: ServerGameState = {
    ...state,
    fen: nextFen,
    pgn: pgnMoves.join(' '),
    turn: chess.turn() as PieceColor,
    status,
    moveSeq: moveRecord.seq,
    moves: allMoves,
    fenHistory: nextFenHistory,
    whiteRemainingMs,
    blackRemainingMs,
    lastMoveAtMs: nowMs,
    completedAtMs,
    winner,
    resultReason,
    drawOfferBy: null,
  };

  return { ok: true, state: nextState, move: moveRecord };
}

export function computeEloDelta(
  ratingA: number,
  ratingB: number,
  scoreA: 1 | 0.5 | 0,
  kFactor = 24
): { deltaA: number; deltaB: number } {
  const expectedA = 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
  const deltaA = Math.round(kFactor * (scoreA - expectedA));
  return { deltaA, deltaB: -deltaA };
}

export function getCapturedPiecesFromFen(fen: string): {
  capturedByWhite: string[];
  capturedByBlack: string[];
  materialAdvantageWhite: number;
} {
  const starting: Record<string, number> = {
    P: 8, N: 2, B: 2, R: 2, Q: 1,
    p: 8, n: 2, b: 2, r: 2, q: 1,
  };
  const current: Record<string, number> = {
    P: 0, N: 0, B: 0, R: 0, Q: 0,
    p: 0, n: 0, b: 0, r: 0, q: 0,
  };
  const boardPart = fen.split(' ')[0];
  for (const ch of boardPart) {
    if (ch in current) current[ch]++;
  }

  const orderWhite = ['q', 'r', 'b', 'n', 'p'];
  const orderBlack = ['Q', 'R', 'B', 'N', 'P'];
  const capturedByWhite: string[] = [];
  const capturedByBlack: string[] = [];

  for (const p of orderWhite) {
    const diff = Math.max(0, starting[p] - current[p]);
    for (let i = 0; i < diff; i++) capturedByWhite.push(p);
  }
  for (const P of orderBlack) {
    const diff = Math.max(0, starting[P] - current[P]);
    for (let i = 0; i < diff; i++) capturedByBlack.push(P);
  }

  const values: Record<string, number> = { q: 9, r: 5, b: 3, n: 3, p: 1 };
  let whiteMat = 0;
  let blackMat = 0;
  for (const k of ['Q', 'R', 'B', 'N', 'P']) whiteMat += current[k] * values[k.toLowerCase()];
  for (const k of ['q', 'r', 'b', 'n', 'p']) blackMat += current[k] * values[k];

  return {
    capturedByWhite,
    capturedByBlack,
    materialAdvantageWhite: whiteMat - blackMat,
  };
}

export function squareToCoords(square: string): { file: number; rank: number } {
  const file = square.charCodeAt(0) - 97; // a=0..h=7
  const rank = Number(square[1]) - 1; // 1=0..8=7
  return { file, rank };
}

export function coordsToSquare(file: number, rank: number): string {
  return `${String.fromCharCode(97 + file)}${rank + 1}`;
}
