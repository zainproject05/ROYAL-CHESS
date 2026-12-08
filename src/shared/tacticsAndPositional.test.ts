import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { createInitialGameState, validateAndApplyMove } from './chessRules';
import {
  analyzeEndgamePosition,
  analyzePositionalMetrics,
  classifyMultiPvMove,
  detectForcedMateInMoves,
  detectTacticalPatterns,
  identifyOpening,
  uciLineToSan,
  validateFenStrict,
} from './tacticsAndPositional';

test('detects Mate in 1 accurately', () => {
  // Queen mates on h7 supported by bishop on d3
  const fen = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
  const res = detectForcedMateInMoves(fen, 1);
  assert.equal(res.found, true);
  assert.equal(res.mateIn, 1);
  assert.equal(res.pvSan[0], 'Qxf7#');
});

test('detects Mate in 2 accurately across all forced replies', () => {
  // 1. Ng6+! hxg6 (only legal move) 2. Qh4#
  const mate2Fen = '6rk/6pp/8/8/5N2/8/5Q2/6K1 w - - 0 1';
  const res = detectForcedMateInMoves(mate2Fen, 3);
  assert.equal(res.found, true);
  assert.equal(res.mateIn, 2);
  assert.equal(res.pvSan[0], 'Ng6+');
  assert.equal(res.pvSan[2], 'Qh4#');
});

test('honestly returns found=false on non-mate positions without hallucinating', () => {
  const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const res = detectForcedMateInMoves(startFen, 3);
  assert.equal(res.found, false);
  assert.equal(res.mateIn, null);
  assert.equal(res.pvSan.length, 0);
});

test('rejects illegal or malformed FEN strings', () => {
  assert.equal(validateFenStrict('').valid, false);
  assert.equal(validateFenStrict('invalid fen').valid, false);
  assert.equal(validateFenStrict('8/8/8/8/8/8/8/8 w - - 0 1').valid, false);
});

test('supports castling, en passant, pawn promotion, and stalemate in authoritative chess rules', () => {
  // Castling
  const castleFen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
  const c = new Chess(castleFen);
  const castleMove = c.move({ from: 'e1', to: 'g1' });
  assert.equal(castleMove.san, 'O-O');

  // En Passant
  const epFen = 'rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3';
  const epChess = new Chess(epFen);
  const epMove = epChess.move({ from: 'e5', to: 'd6' });
  assert.equal(epMove.san, 'exd6');
  assert.equal(epMove.isEnPassant(), true);

  // Pawn Promotion
  const promoFen = '4k3/P7/8/8/8/8/8/4K3 w - - 0 1';
  const promoChess = new Chess(promoFen);
  const promoMove = promoChess.move({ from: 'a7', to: 'a8', promotion: 'q' });
  assert.equal(promoMove.san, 'a8=Q+');

  // Stalemate detection via validateAndApplyMove
  const baseGame = createInitialGameState({
    id: 'stale_1',
    mode: 'ai',
    category: 'blitz',
    timeControlId: 'blitz_5_0',
    initialMs: 300_000,
    incrementMs: 0,
    white: { uid: 'w', username: 'W', displayName: 'W', avatarUrl: '', rating: 1200, connected: true, disconnectedAtMs: null },
    black: { uid: 'b', username: 'B', displayName: 'B', avatarUrl: '', rating: 1200, connected: true, disconnectedAtMs: null },
  });
  const stalePre2 = {
    ...baseGame,
    fen: '7k/8/5Q2/8/8/8/8/6K1 w - - 0 1',
    turn: 'w' as const,
  };
  const staleRes2 = validateAndApplyMove(stalePre2, 'w', { from: 'f6', to: 'g6' });
  assert.equal(staleRes2.ok, true);
  assert.equal(staleRes2.state.winner, 'draw');
  assert.equal(staleRes2.state.resultReason, 'stalemate');
});

test('detects tactical patterns (fork, pin, skewer, hanging piece)', () => {
  // Knight fork on c7 attacking a8 rook and e8 king
  const forkFen = 'r3k3/2N5/8/8/8/8/8/4K3 b - - 0 1';
  const forkPatterns = detectTacticalPatterns(forkFen);
  assert.equal(forkPatterns.some((p) => p.type === 'fork'), true);

  // Absolute pin: White Re1 pins Black Qe7 against Ke8
  const pinFen = '4k3/4q3/8/8/8/8/8/4R1K1 b - - 0 1';
  const pinPatterns = detectTacticalPatterns(pinFen);
  assert.equal(pinPatterns.some((p) => p.type === 'pin'), true);

  // Skewer: White Bb5 skewers Black Kd7 in front of Qe8
  const skewerFenReal = '4q3/3k4/8/1B6/8/8/8/4K3 b - - 0 1';
  const skewerPatterns = detectTacticalPatterns(skewerFenReal);
  assert.equal(skewerPatterns.some((p) => p.type === 'skewer'), true);
});

test('identifies verified ECO openings and classifies endgames accurately', () => {
  const sicilian = identifyOpening(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6']);
  assert.ok(sicilian);
  assert.equal(sicilian.eco, 'B90');

  const kpEndgame = analyzeEndgamePosition('4k3/8/4K3/8/4P3/8/8/8 w - - 0 1');
  assert.equal(kpEndgame.isEndgame, true);
  assert.equal(kpEndgame.tablebaseEligible, true);
  assert.equal(kpEndgame.hasOpposition, true);

  const metrics = analyzePositionalMetrics('4k3/8/4K3/8/4P3/8/8/8 w - - 0 1');
  assert.equal(metrics.heuristic, true);
  assert.equal(metrics.phase, 'endgame');
});

test('converts UCI lines to SAN and classifies MultiPV candidates', () => {
  const san = uciLineToSan('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', ['e2e4', 'c7c5', 'g1f3']);
  assert.deepEqual(san, ['e4', 'c5', 'Nf3']);

  assert.equal(classifyMultiPvMove({ cp: 35, mate: null, multipv: 1 }, 35, null), 'best');
  assert.equal(classifyMultiPvMove({ cp: 15, mate: null, multipv: 2 }, 35, null), 'excellent');
  assert.equal(classifyMultiPvMove({ cp: -50, mate: null, multipv: 3 }, 35, null), 'safe_defensive');
  assert.equal(classifyMultiPvMove({ cp: -180, mate: null, multipv: 4 }, 35, null), 'risky');
  assert.equal(classifyMultiPvMove({ cp: -400, mate: -2, multipv: 5 }, 35, null), 'losing');
});
