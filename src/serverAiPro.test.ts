import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import {
  CHESS_ARENAS,
  CHESS_BOARDS,
  CHESS_TABLES,
  PIECE_SETS,
} from './shared/catalog';
import fs from 'node:fs';
import {
  handleAiProAnalyze,
  handleAiProLock,
  handleAiProStatus,
  handleAiProUnlock,
  handleAiProVision,
  isServerStockfishReady,
  resolveStockfishEnginePath,
  runStockfishNode,
  verifyUniversalPasscode,
} from './serverAiPro';
import {
  generateCryptographicRoomCode,
  handleAuthorizedTimeoutSweep,
  handleDiagnostics,
  isValidUuid,
} from './backend/gameHandlers';
import { computeHomography, fenToRows, parsePgnToPosition, rowsToFen } from './lib/visionPipeline';
import healthFn from '../netlify/functions/health';
import diagnosticsFn from '../netlify/functions/diagnostics';
import gamesFn from '../netlify/functions/games';
import matchmakingFn from '../netlify/functions/matchmaking';
import roomsFn from '../netlify/functions/rooms';
import chatFn from '../netlify/functions/chat';
import aiProFn from '../netlify/functions/ai-pro';

test('Stockfish 19 NNUE analyzes tactical position with MultiPV and validates every move', async () => {
  const fen = '5rk1/5ppp/8/4Q3/8/8/5PPP/3R2K1 w - - 0 1';
  const res = await runStockfishNode({
    fen,
    level: 3,
    multiPv: 3,
    customDepth: 12,
    customTimeMs: 2200,
  });

  assert.equal(res.engineBackend, 'stockfish_19_server');
  assert.ok(res.candidates.length >= 1, 'Expected at least 1 MultiPV candidate');
  const top = res.candidates[0];
  assert.ok(top.uci.length >= 4);

  const chess = new Chess(fen);
  const legalMove = chess.move({
    from: top.from,
    to: top.to,
    promotion: top.promotion,
  });
  assert.ok(legalMove, `Stockfish move ${top.uci} must be legal`);
  assert.ok(res.evalCpWhite > 200 || (top.mate !== null && top.mate > 0), 'Expected decisive White advantage');
});

test('Stockfish 19 NNUE detects forced smothered Mate in 2 accurately', async () => {
  const mateIn2Fen = '5r1k/6pp/7N/8/8/1Q6/8/6K1 w - - 0 1';
  const res = await runStockfishNode({
    fen: mateIn2Fen,
    level: 3,
    multiPv: 2,
    customDepth: 10,
    customTimeMs: 2000,
  });

  assert.equal(res.mateSequence.found, true, 'Expected Stockfish to find forced mate-in-2');
  assert.equal(res.mateSequence.mateIn, 2);
  assert.equal(res.candidates[0].uci, 'b3g8', `Expected Qg8+ (b3g8), got ${res.candidates[0].uci}`);
  assert.ok(res.mateSequence.lines.length >= 3, 'Expected full PV alternating lines ending in mate');
});

test('Stockfish 19 NNUE computes solid defensive move when side to move is under threat', async () => {
  const scholarThreatFen = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3';
  const res = await runStockfishNode({
    fen: scholarThreatFen,
    level: 2,
    multiPv: 3,
    customDepth: 10,
    customTimeMs: 1800,
  });

  assert.ok(res.candidates.length >= 1);
  const best = res.candidates[0];
  assert.ok(
    ['g7g6', 'd8e7', 'd8f6', 'g8h6'].includes(best.uci),
    `Expected valid Scholar's mate defense, got ${best.uci} (${best.san})`
  );
});

test('Universal AI PRO passcode verification rejects blank/wrong passcodes and respects env override', () => {
  const prev = process.env.AI_PRO_ACCESS_PASSCODE;
  process.env.AI_PRO_ACCESS_PASSCODE = 'royal-test-key-99';
  assert.equal(verifyUniversalPasscode('royal-test-key-99'), true);
  assert.equal(verifyUniversalPasscode('wrong-passcode'), false);
  assert.equal(verifyUniversalPasscode(''), false);
  if (prev === undefined) delete process.env.AI_PRO_ACCESS_PASSCODE;
  else process.env.AI_PRO_ACCESS_PASSCODE = prev;
});

test('AI PRO unlock, status, analyze guard, and lock lifecycle enforces session tokens', async () => {
  const prev = process.env.AI_PRO_ACCESS_PASSCODE;
  process.env.AI_PRO_ACCESS_PASSCODE = 'unit-test-passcode-v7';
  try {
    const blockedAnalyze = await handleAiProAnalyze({
      clientIp: '127.0.0.10',
      body: { fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' },
    });
    assert.equal(blockedAnalyze.status, 403);

    const wrongUnlock = await handleAiProUnlock({
      clientIp: '127.0.0.11',
      body: { passcode: 'bad-pass' },
    });
    assert.equal(wrongUnlock.status, 401);

    const unlockRes = await handleAiProUnlock({
      clientIp: '127.0.0.12',
      body: { passcode: 'unit-test-passcode-v7' },
    });
    assert.equal(unlockRes.status, 200);
    const token = String(unlockRes.body.token || '');
    assert.ok(token.length >= 32);

    const statusOpen = await handleAiProStatus({ clientIp: '127.0.0.12', aiProToken: token });
    assert.equal(statusOpen.status, 200);
    assert.equal(statusOpen.body.unlocked, true);

    await handleAiProLock({ clientIp: '127.0.0.12', aiProToken: token });
    const statusRevoked = await handleAiProStatus({ clientIp: '127.0.0.12', aiProToken: token });
    assert.equal(statusRevoked.body.unlocked, false);
  } finally {
    if (prev === undefined) delete process.env.AI_PRO_ACCESS_PASSCODE;
    else process.env.AI_PRO_ACCESS_PASSCODE = prev;
  }
});

test('Cryptographic private room codes exclude ambiguous characters and diagnostics requires auth', async () => {
  const codes = new Set<string>();
  for (let i = 0; i < 40; i++) {
    const code = generateCryptographicRoomCode();
    assert.equal(code.length, 6);
    assert.match(code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
    codes.add(code);
  }
  assert.ok(codes.size >= 38);

  const diagRes = await handleDiagnostics(undefined);
  assert.equal(diagRes.status, 401);
});

test('Studio catalog exposes 12 pieces x 10 boards x 8 tables x 10 arenas = 9,600 combinations', () => {
  assert.equal(PIECE_SETS.length, 12);
  assert.equal(CHESS_BOARDS.length, 10);
  assert.equal(CHESS_TABLES.length, 8);
  assert.equal(CHESS_ARENAS.length, 10);
  assert.equal(
    PIECE_SETS.length * CHESS_BOARDS.length * CHESS_TABLES.length * CHESS_ARENAS.length,
    9600
  );
});

test('Server Stockfish 19 NNUE binary path resolves reliably for Node and Netlify bundling', () => {
  const resolved = resolveStockfishEnginePath();
  assert.ok(resolved, 'Expected resolveStockfishEnginePath() to locate binary');
  assert.equal(fs.existsSync(resolved!), true);
  assert.equal(isServerStockfishReady(), true);
});

test('UUID validation rejects PostgREST filter injection payloads and malformed IDs', () => {
  assert.equal(isValidUuid('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(isValidUuid('invalid-id'), false);
  assert.equal(isValidUuid('550e8400-e29b-41d4-a716-446655440000,status.eq.completed'), false);
  assert.equal(isValidUuid(''), false);
});

test('Authorized timeout sweep blocks anonymous HTTP triggers and validates CRON_SECRET', async () => {
  const unauth = await handleAuthorizedTimeoutSweep(undefined, undefined);
  assert.equal(unauth.status, 401);

  const prevCron = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'royal-test-cron-secret-v8';
  try {
    const wrongSecret = await handleAuthorizedTimeoutSweep(undefined, 'wrong-secret');
    assert.equal(wrongSecret.status, 401);

    const validSecret = await handleAuthorizedTimeoutSweep(undefined, 'royal-test-cron-secret-v8');
    assert.equal(validSecret.status, 200);
  } finally {
    if (prevCron === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prevCron;
  }
});

test('AI Vision guards token, payload validation, and reports unconfigured GEMINI_API_KEY honestly', async () => {
  const unauthVision = await handleAiProVision({
    clientIp: '127.0.0.20',
    body: { imageDataUrl: 'data:image/png;base64,AAAA' },
  });
  assert.equal(unauthVision.status, 403);

  const prevPass = process.env.AI_PRO_ACCESS_PASSCODE;
  const prevGemini = process.env.GEMINI_API_KEY;
  process.env.AI_PRO_ACCESS_PASSCODE = 'vision-test-pass-v8';
  delete process.env.GEMINI_API_KEY;
  try {
    const unlock = await handleAiProUnlock({
      clientIp: '127.0.0.21',
      body: { passcode: 'vision-test-pass-v8' },
    });
    const token = String(unlock.body.token || '');

    const badImg = await handleAiProVision({
      clientIp: '127.0.0.21',
      aiProToken: token,
      body: { imageDataUrl: 'not-a-data-url' },
    });
    assert.equal(badImg.status, 400);

    const missingKey = await handleAiProVision({
      clientIp: '127.0.0.21',
      aiProToken: token,
      body: { imageDataUrl: 'data:image/png;base64,iVBORw0KGgo=' },
    });
    assert.equal(missingKey.status, 503);
  } finally {
    if (prevPass === undefined) delete process.env.AI_PRO_ACCESS_PASSCODE;
    else process.env.AI_PRO_ACCESS_PASSCODE = prevPass;
    if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
  }
});

test('AI Vision pipeline pure functions handle homography, FEN matrix round-trip, and PGN parsing', () => {
  const quad = [
    { x: 0, y: 0 },
    { x: 512, y: 0 },
    { x: 512, y: 512 },
    { x: 0, y: 512 },
  ];
  const H = computeHomography(quad, quad);
  assert.ok(Math.abs(H[0] - 1) < 1e-6);
  assert.ok(Math.abs(H[4] - 1) < 1e-6);
  assert.ok(Math.abs(H[1]) < 1e-6);

  const sampleFen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 1';
  const rows = fenToRows(sampleFen);
  assert.equal(rows.length, 8);
  assert.equal(rows[0][0], 'bR');
  assert.equal(rows[5][5], 'wN');
  assert.equal(rowsToFen(rows, 'w', 'KQkq'), sampleFen);

  const pgnOk = parsePgnToPosition('1. e4 c5 2. Nf3 d6');
  assert.equal(pgnOk.valid, true);
  assert.deepEqual(pgnOk.moves, ['e4', 'c5', 'Nf3', 'd6']);

  const pgnBad = parsePgnToPosition('1. e4 Zz9');
  assert.equal(pgnBad.valid, false);
});

test('Netlify functions enforce strict HTTP methods, 404 unknown tails, and auth guards', async () => {
  const stubCtx = { ip: '127.0.0.30' } as never;

  const hGet = await healthFn(new Request('https://example.com/api/health', { method: 'GET' }), stubCtx);
  assert.equal(hGet.status, 200);
  const hBody = (await hGet.json()) as { ok: boolean; brand: string };
  assert.equal(hBody.ok, true);
  assert.match(hBody.brand, /V8\.0/);

  const hPost = await healthFn(new Request('https://example.com/api/health', { method: 'POST' }), stubCtx);
  assert.equal(hPost.status, 405);

  const dPost = await diagnosticsFn(new Request('https://example.com/api/diagnostics', { method: 'POST' }), stubCtx);
  assert.equal(dPost.status, 405);
  const dUnauth = await diagnosticsFn(new Request('https://example.com/api/diagnostics', { method: 'GET' }), stubCtx);
  assert.equal(dUnauth.status, 401);

  const mmGet = await matchmakingFn(new Request('https://example.com/api/matchmaking/join', { method: 'GET' }), stubCtx);
  assert.equal(mmGet.status, 405);
  const mmUnknown = await matchmakingFn(new Request('https://example.com/api/matchmaking/unknown', { method: 'POST' }), stubCtx);
  assert.equal(mmUnknown.status, 404);
  const mmUnauth = await matchmakingFn(new Request('https://example.com/api/matchmaking/join', { method: 'POST', body: '{}' }), stubCtx);
  assert.equal(mmUnauth.status, 401);

  const gGet = await gamesFn(new Request('https://example.com/api/games/move', { method: 'GET' }), stubCtx);
  assert.equal(gGet.status, 405);
  const gSweepUnauth = await gamesFn(new Request('https://example.com/api/games/timeout-sweep', { method: 'POST' }), stubCtx);
  assert.equal(gSweepUnauth.status, 401);
  const gUnknown = await gamesFn(new Request('https://example.com/api/games/unknown', { method: 'POST' }), stubCtx);
  assert.equal(gUnknown.status, 404);

  const rUnknown = await roomsFn(new Request('https://example.com/api/rooms/unknown', { method: 'POST' }), stubCtx);
  assert.equal(rUnknown.status, 404);
  const rGet = await roomsFn(new Request('https://example.com/api/rooms/create', { method: 'GET' }), stubCtx);
  assert.equal(rGet.status, 405);

  const cBad = await chatFn(new Request('https://example.com/api/chat/invalid', { method: 'POST' }), stubCtx);
  assert.equal(cBad.status, 404);

  const aiBadMethod = await aiProFn(new Request('https://example.com/api/ai-pro/unlock', { method: 'GET' }), stubCtx);
  assert.equal(aiBadMethod.status, 405);
  const aiStatus = await aiProFn(new Request('https://example.com/api/ai-pro/status', { method: 'GET' }), stubCtx);
  assert.equal(aiStatus.status, 200);
});
