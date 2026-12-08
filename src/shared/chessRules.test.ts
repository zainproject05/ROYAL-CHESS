import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canClaimFiftyMoveRule,
  canClaimThreefoldRepetition,
  computeEloDelta,
  createInitialGameState,
  getCapturedPiecesFromFen,
  hasInsufficientMatingMaterial,
  syncClocksAndCheckTimeout,
  validateAndApplyMove,
} from './chessRules';

function makeTestGame(overrides: Partial<Parameters<typeof createInitialGameState>[0]> = {}) {
  return createInitialGameState({
    id: 'game_1',
    mode: 'ranked',
    category: 'blitz',
    timeControlId: 'blitz_3_2',
    initialMs: 180_000,
    incrementMs: 2_000,
    white: {
      uid: 'uid_white',
      username: 'WhiteKing',
      displayName: 'White King',
      avatarUrl: '',
      rating: 1200,
      connected: true,
      disconnectedAtMs: null,
    },
    black: {
      uid: 'uid_black',
      username: 'BlackQueen',
      displayName: 'Black Queen',
      avatarUrl: '',
      rating: 1200,
      connected: true,
      disconnectedAtMs: null,
    },
    nowMs: 1_000_000,
    ...overrides,
  });
}

test('validates legal move and rejects opponent piece / out of turn / illegal moves', () => {
  const g0 = makeTestGame();

  // Out-of-turn player rejected
  const wrongTurn = validateAndApplyMove(g0, 'uid_black', { from: 'e7', to: 'e5' }, 1_001_000);
  assert.equal(wrongTurn.ok, false);

  // Moving opponent piece rejected
  const oppPiece = validateAndApplyMove(g0, 'uid_white', { from: 'e7', to: 'e5' }, 1_001_000);
  assert.equal(oppPiece.ok, false);

  // Illegal pawn jump rejected
  const illegal = validateAndApplyMove(g0, 'uid_white', { from: 'e2', to: 'e5' }, 1_001_000);
  assert.equal(illegal.ok, false);

  // Legal move e2 -> e4 succeeds
  const legal = validateAndApplyMove(g0, 'uid_white', { from: 'e2', to: 'e4' }, 1_001_000);
  assert.equal(legal.ok, true);
  assert.equal(legal.state.turn, 'b');
  assert.equal(legal.state.moveSeq, 1);
  assert.equal(legal.move?.san, 'e4');
  // Clock: first move doesn't drain pre-start, adds increment
  assert.equal(legal.state.whiteRemainingMs, 182_000);
});

test('enforces clock deduction, increment, and stale sequence rejection', () => {
  const g0 = makeTestGame();
  const r1 = validateAndApplyMove(g0, 'uid_white', { from: 'e2', to: 'e4' }, 1_001_000);
  assert.equal(r1.ok, true);

  // Stale expectedSeq rejected
  const stale = validateAndApplyMove(r1.state, 'uid_black', { from: 'e7', to: 'e5', expectedSeq: 0 }, 1_005_000);
  assert.equal(stale.ok, false);

  // Black takes 5 seconds -> 180_000 - 5_000 + 2_000 = 177_000
  const r2 = validateAndApplyMove(r1.state, 'uid_black', { from: 'e7', to: 'e5', expectedSeq: 1 }, 1_006_000);
  assert.equal(r2.ok, true);
  assert.equal(r2.state.blackRemainingMs, 177_000);
});

test('detects checkmate accurately (Fools Mate)', () => {
  let state = makeTestGame();
  state = validateAndApplyMove(state, 'uid_white', { from: 'f2', to: 'f3' }, 1_001_000).state;
  state = validateAndApplyMove(state, 'uid_black', { from: 'e7', to: 'e5' }, 1_002_000).state;
  state = validateAndApplyMove(state, 'uid_white', { from: 'g2', to: 'g4' }, 1_003_000).state;
  const mate = validateAndApplyMove(state, 'uid_black', { from: 'd8', to: 'h4' }, 1_004_000);

  assert.equal(mate.ok, true);
  assert.equal(mate.state.status, 'completed');
  assert.equal(mate.state.winner, 'b');
  assert.equal(mate.state.resultReason, 'checkmate');

  // Further moves rejected after match completion
  const afterMate = validateAndApplyMove(mate.state, 'uid_white', { from: 'a2', to: 'a3' }, 1_005_000);
  assert.equal(afterMate.ok, false);
});

test('handles timeout with insufficient mating material as draw instead of loss', () => {
  const state = makeTestGame({
    initialMs: 5_000,
    incrementMs: 0,
  });
  // Override FEN to K+P vs K (white has pawn, black only has king) and black's turn? No, white runs out of time while black only has bare King -> draw!
  const custom = {
    ...state,
    fen: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1',
    turn: 'w' as const,
    moveSeq: 10,
    whiteRemainingMs: 1_000,
    lastMoveAtMs: 1_000_000,
  };
  assert.equal(hasInsufficientMatingMaterial(custom.fen, 'b'), true);
  const timedOut = syncClocksAndCheckTimeout(custom, 1_005_000);
  assert.equal(timedOut.status, 'completed');
  assert.equal(timedOut.winner, 'draw');
  assert.equal(timedOut.resultReason, 'timeout_insufficient_material');
});

test('detects threefold repetition and fifty-move claim eligibility', () => {
  let state = makeTestGame();
  const seq: Array<[string, string, string]> = [
    ['uid_white', 'g1', 'f3'],
    ['uid_black', 'g8', 'f6'],
    ['uid_white', 'f3', 'g1'],
    ['uid_black', 'f6', 'g8'],
    ['uid_white', 'g1', 'f3'],
    ['uid_black', 'g8', 'f6'],
    ['uid_white', 'f3', 'g1'],
    ['uid_black', 'f6', 'g8'],
  ];
  let t = 1_001_000;
  for (const [uid, from, to] of seq) {
    state = validateAndApplyMove(state, uid, { from, to }, t).state;
    t += 1000;
  }
  assert.equal(canClaimThreefoldRepetition(state), true);

  const fiftyState = {
    ...state,
    fen: '4k3/8/8/8/8/8/4R3/4K3 w - - 100 70',
  };
  assert.equal(canClaimFiftyMoveRule(fiftyState), true);
});

test('computes symmetric Elo deltas and captured material', () => {
  const { deltaA, deltaB } = computeEloDelta(1200, 1200, 1, 24);
  assert.equal(deltaA, 12);
  assert.equal(deltaB, -12);

  const captured = getCapturedPiecesFromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBN1 w Qkq - 0 1');
  assert.deepEqual(captured.capturedByBlack, ['R']);
  assert.equal(captured.materialAdvantageWhite, -5);
});
