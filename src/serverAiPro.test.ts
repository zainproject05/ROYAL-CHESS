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
  buildSlimGameStateFromRow,
  generateCryptographicRoomCode,
  handleAuthorizedTimeoutSweep,
  handleDiagnostics,
  isValidUuid,
} from './backend/gameHandlers';
import { isServerStockfishReady as isLightweightStockfishReady } from './backend/stockfishCheck';
import { createInitialGameState, validateAndApplyMove } from './shared/chessRules';
import { useGameStore } from './store/useGameStore';
import {
  generateMoveIdempotencyKey,
  reconcileRealtimeGameRow,
} from './services/realtimeMultiplayer';
import {
  AdaptiveQualityController,
  computeMoveAnimationDurationSec,
  detectInitialAutoTier,
  getAnimationPresetFromSpeed,
  getSpeedFromAnimationPreset,
  normalizeGraphicsPreset,
  resolveGraphicsTier,
} from './lib/perfMonitor';
import { clearPieceCaches, getPieceMergedGeometries } from './three/pieces';
import { getSquareFromWorldPoint, squareToWorldPos } from './three/tables';
import { BotWorkerController } from './lib/botController';
import { computeHomography, fenToRows, parsePgnToPosition, rowsToFen } from './lib/visionPipeline';
import {
  buildOAuthRedirectUrl,
  buildRoomInviteUrl,
  PRODUCTION_APP_ORIGIN,
  PRODUCTION_OAUTH_REDIRECT_URL,
  resolveAppOrigin,
  stripProcessedOAuthParams,
} from './shared/urlConfig';
import { isAllowedCorsOrigin, resolveBackendAppUrl } from './backend/httpCors';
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
  const hBody = (await hGet.json()) as { ok: boolean; brand: string; appOrigin: string };
  assert.equal(hBody.ok, true);
  assert.match(hBody.brand, /V9\.0/);
  assert.equal(hBody.appOrigin, resolveBackendAppUrl());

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

test('V8.1 OAuth redirect and room invite URL builders enforce https://royalchesszenn.netlify.app in production', () => {
  assert.equal(buildOAuthRedirectUrl(PRODUCTION_APP_ORIGIN), PRODUCTION_OAUTH_REDIRECT_URL);
  assert.equal(
    buildOAuthRedirectUrl('https://deploy-preview-14--royalchesszenn.netlify.app'),
    'https://deploy-preview-14--royalchesszenn.netlify.app/'
  );
  // Outdated legacy domain must always rewrite to official production domain
  assert.equal(
    buildOAuthRedirectUrl('https://royalchess.netlify.app'),
    'https://royalchesszenn.netlify.app/'
  );
  // Local dev works only when browser origin itself is localhost/127.0.0.1
  assert.equal(buildOAuthRedirectUrl('http://localhost:3000'), 'http://localhost:3000/');
  // Absent or unrecognized origins must never fall back to localhost
  assert.equal(resolveAppOrigin(undefined, 'http://localhost:3000'), 'https://royalchesszenn.netlify.app');
  assert.equal(buildOAuthRedirectUrl('https://untrusted.example.com'), 'https://royalchesszenn.netlify.app/');

  assert.equal(
    buildRoomInviteUrl('ab12cd', 'https://royalchesszenn.netlify.app'),
    'https://royalchesszenn.netlify.app/?room=AB12CD'
  );
  assert.equal(
    buildRoomInviteUrl('ab12cd', 'https://royalchess.netlify.app'),
    'https://royalchesszenn.netlify.app/?room=AB12CD'
  );
});

test('V8.1 PKCE OAuth URL cleanup removes auth params while preserving pending room codes', () => {
  const withRoom = stripProcessedOAuthParams(
    'https://royalchesszenn.netlify.app/?code=pkce-123&state=abc&room=XY78KM'
  );
  assert.equal(withRoom.hadOAuthParams, true);
  assert.equal(withRoom.oauthError, null);
  assert.equal(withRoom.cleanedHref, 'https://royalchesszenn.netlify.app/?room=XY78KM');

  const withErr = stripProcessedOAuthParams(
    'https://royalchesszenn.netlify.app/?error=access_denied&error_description=User+cancelled'
  );
  assert.equal(withErr.hadOAuthParams, true);
  assert.equal(withErr.oauthError, 'User cancelled');
  assert.equal(withErr.cleanedHref, 'https://royalchesszenn.netlify.app/');

  const withHash = stripProcessedOAuthParams(
    'https://royalchesszenn.netlify.app/#access_token=tok&refresh_token=ref'
  );
  assert.equal(withHash.hadOAuthParams, true);
  assert.equal(withHash.cleanedHref, 'https://royalchesszenn.netlify.app/');
});

test('V8.1 CORS policy allows official production origin and rejects legacy/untrusted origins', async () => {
  const prevAppUrl = process.env.APP_URL;
  try {
    process.env.APP_URL = 'https://royalchess.netlify.app';
    assert.equal(resolveBackendAppUrl(), 'https://royalchesszenn.netlify.app');

    delete process.env.APP_URL;
    assert.equal(resolveBackendAppUrl(), 'https://royalchesszenn.netlify.app');

    assert.equal(
      isAllowedCorsOrigin('https://royalchesszenn.netlify.app'),
      'https://royalchesszenn.netlify.app'
    );
    assert.equal(
      isAllowedCorsOrigin('https://deploy-preview-8--royalchesszenn.netlify.app'),
      'https://deploy-preview-8--royalchesszenn.netlify.app'
    );
    assert.equal(isAllowedCorsOrigin('http://localhost:3000'), 'http://localhost:3000');
    assert.equal(isAllowedCorsOrigin('https://royalchess.netlify.app'), null);
    assert.equal(isAllowedCorsOrigin('https://evil.example.org'), null);

    const stubCtx = { ip: '127.0.0.31' } as never;
    const okPreflight = await healthFn(
      new Request('https://royalchesszenn.netlify.app/api/health', {
        method: 'OPTIONS',
        headers: { origin: 'https://royalchesszenn.netlify.app' },
      }),
      stubCtx
    );
    assert.equal(okPreflight.status, 204);
    assert.equal(
      okPreflight.headers.get('Access-Control-Allow-Origin'),
      'https://royalchesszenn.netlify.app'
    );

    const blockedPreflight = await healthFn(
      new Request('https://royalchesszenn.netlify.app/api/health', {
        method: 'OPTIONS',
        headers: { origin: 'https://royalchess.netlify.app' },
      }),
      stubCtx
    );
    assert.equal(blockedPreflight.status, 204);
    assert.equal(blockedPreflight.headers.get('Access-Control-Allow-Origin'), null);
  } finally {
    if (prevAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = prevAppUrl;
  }
});

function makeTestGame(id = '550e8400-e29b-41d4-a716-446655440001') {
  return createInitialGameState({
    id,
    mode: 'ranked',
    category: 'blitz',
    timeControlId: 'blitz_5_3',
    initialMs: 300000,
    incrementMs: 3000,
    nowMs: 1_700_000_000_000,
    white: {
      uid: 'white-uid-1',
      username: 'WhiteGM',
      displayName: 'White Grandmaster',
      avatarUrl: '',
      rating: 1650,
      connected: true,
      disconnectedAtMs: null,
    },
    black: {
      uid: 'black-uid-2',
      username: 'BlackGM',
      displayName: 'Black Grandmaster',
      avatarUrl: '',
      rating: 1640,
      connected: true,
      disconnectedAtMs: null,
    },
  });
}

test('V9.0 store optimistic moves, slim server merge, stale seq guard, and rollback recover cleanly', () => {
  const initial = makeTestGame();
  const move1 = validateAndApplyMove(initial, 'white-uid-1', { from: 'e2', to: 'e4', expectedSeq: 0 }, 1_700_000_001_000);
  assert.equal(move1.ok, true);
  const move2 = validateAndApplyMove(move1.state, 'black-uid-2', { from: 'c7', to: 'c5', expectedSeq: 1 }, 1_700_000_002_000);
  assert.equal(move2.ok, true);

  const store = useGameStore.getState();
  store.setActiveGame(null);
  store.setPendingOptimisticMove(null);

  // Authoritative base state with 2 full moves
  store.setActiveGame(move2.state);
  assert.equal(useGameStore.getState().activeGame?.moves.length, 2);

  // Optimistic move 3 by White
  const idem = generateMoveIdempotencyKey(initial.id, 2);
  assert.ok(idem.startsWith('mv_2_'));
  const optMove3 = validateAndApplyMove(move2.state, 'white-uid-1', { from: 'g1', to: 'f3', expectedSeq: 2 }, 1_700_000_003_000);
  assert.equal(optMove3.ok, true);
  store.setPendingOptimisticMove({
    gameId: initial.id,
    expectedSeq: 2,
    idempotencyKey: idem,
    snapshot: move2.state,
  });
  store.setActiveGame(optMove3.state, 1_700_000_003_000, { isOptimistic: true });
  assert.equal(useGameStore.getState().activeGame?.moveSeq, 3);
  assert.equal(useGameStore.getState().activeGame?.moves.length, 3);

  // Slim authoritative server response for move 3 (empty historical profiles/moves except delta) must preserve full move list and player names
  const slimMove3 = buildSlimGameStateFromRow({
    id: initial.id,
    mode: initial.mode,
    category: initial.category,
    time_control_id: initial.timeControlId,
    initial_ms: initial.initialMs,
    increment_ms: initial.incrementMs,
    white_user_id: initial.white.uid,
    black_user_id: initial.black.uid,
    white_rating_snapshot: 1650,
    black_rating_snapshot: 1640,
    fen: optMove3.state.fen,
    pgn: optMove3.state.pgn,
    turn: optMove3.state.turn,
    status: optMove3.state.status,
    move_seq: 3,
    fen_history: optMove3.state.fenHistory,
    white_remaining_ms: optMove3.state.whiteRemainingMs,
    black_remaining_ms: optMove3.state.blackRemainingMs,
    last_move_at: new Date(1_700_000_003_000).toISOString(),
    started_at: new Date(initial.startedAtMs).toISOString(),
  });
  slimMove3.moves = optMove3.move ? [optMove3.move] : [];
  store.setActiveGame(slimMove3, 1_700_000_003_100);
  const mergedAfterServer = useGameStore.getState().activeGame!;
  assert.equal(mergedAfterServer.moves.length, 3);
  assert.equal(mergedAfterServer.white.username, 'WhiteGM');
  assert.equal(mergedAfterServer.black.username, 'BlackGM');
  // Authoritative confirmation clears pending optimistic token so it cannot roll back afterward
  assert.equal(useGameStore.getState().pendingOptimisticMove, null);
  assert.equal(store.rollbackOptimisticMove(initial.id, idem), false);

  // Stale moveSeq update must be ignored unless forceRollback is true
  store.setActiveGame(move1.state);
  assert.equal(useGameStore.getState().activeGame?.moveSeq, 3);

  // Unconfirmed optimistic move 4 rejected -> rollback restores authoritative moveSeq 3
  const idem4 = generateMoveIdempotencyKey(initial.id, 3);
  const optMove4 = validateAndApplyMove(mergedAfterServer, 'black-uid-2', { from: 'e7', to: 'e6', expectedSeq: 3 }, 1_700_000_004_000);
  assert.equal(optMove4.ok, true);
  store.setPendingOptimisticMove({
    gameId: initial.id,
    expectedSeq: 3,
    idempotencyKey: idem4,
    snapshot: mergedAfterServer,
  });
  store.setActiveGame(optMove4.state, 1_700_000_004_000, { isOptimistic: true });
  assert.equal(useGameStore.getState().activeGame?.moveSeq, 4);

  const rolledBack = store.rollbackOptimisticMove(initial.id, idem4);
  assert.equal(rolledBack, true);
  assert.equal(useGameStore.getState().activeGame?.moveSeq, 3);
  assert.equal(useGameStore.getState().pendingOptimisticMove, null);

  // Explicit forceRollback overrides stale-seq guard when resyncing
  store.setActiveGame(move2.state, undefined, { forceRollback: true });
  assert.equal(useGameStore.getState().activeGame?.moveSeq, 2);

  store.setActiveGame(null);
});

test('V9.0 Realtime reconciliation patches sequential updates without HTTP sync and flags gaps', () => {
  const initial = makeTestGame();
  const move1 = validateAndApplyMove(initial, 'white-uid-1', { from: 'e2', to: 'e4', expectedSeq: 0 }, 1_700_000_001_000);
  assert.equal(move1.ok, true);
  const move2 = validateAndApplyMove(move1.state, 'black-uid-2', { from: 'e7', to: 'e5', expectedSeq: 1 }, 1_700_000_002_000);
  assert.equal(move2.ok, true);

  // Self-echo with identical move_seq and metadata -> ignore
  const selfEcho = reconcileRealtimeGameRow(move1.state, {
    id: initial.id,
    move_seq: 1,
    status: 'active',
    draw_offer_by: null,
    rematch_requests: [],
  });
  assert.equal(selfEcho.kind, 'ignore');

  // Metadata-only update (draw offer) -> patch in-place
  const drawOffer = reconcileRealtimeGameRow(move1.state, {
    id: initial.id,
    move_seq: 1,
    status: 'active',
    draw_offer_by: 'w',
    rematch_requests: [],
  });
  assert.equal(drawOffer.kind, 'patched');
  if (drawOffer.kind === 'patched') {
    assert.equal(drawOffer.game.drawOfferBy, 'w');
  }

  // Sequential single-move advance -> patched without needing full sync
  const sequential = reconcileRealtimeGameRow(move1.state, {
    id: initial.id,
    move_seq: 2,
    fen: move2.state.fen,
    pgn: move2.state.pgn,
    turn: 'w',
    status: 'active',
    white_remaining_ms: move2.state.whiteRemainingMs,
    black_remaining_ms: move2.state.blackRemainingMs,
    last_move_at: new Date(1_700_000_002_000).toISOString(),
  });
  assert.equal(sequential.kind, 'patched');
  if (sequential.kind === 'patched') {
    assert.equal(sequential.game.moveSeq, 2);
    assert.equal(sequential.game.moves.length, 2);
    assert.equal(sequential.game.moves[1].san, 'e5');
  }

  // Sequence gap (> +1) -> needs_sync fallback
  const gap = reconcileRealtimeGameRow(move1.state, {
    id: initial.id,
    move_seq: 4,
    status: 'active',
  });
  assert.equal(gap.kind, 'needs_sync');
});

test('V9.0 slim server state preserves incremental PGN history across moves', () => {
  const initial = makeTestGame();
  const move1 = validateAndApplyMove(initial, 'white-uid-1', { from: 'd2', to: 'd4', expectedSeq: 0 }, 1_700_000_001_000);
  const move2 = validateAndApplyMove(move1.state, 'black-uid-2', { from: 'd7', to: 'd5', expectedSeq: 1 }, 1_700_000_002_000);

  const slimBeforeMove3 = buildSlimGameStateFromRow({
    id: initial.id,
    mode: initial.mode,
    category: initial.category,
    time_control_id: initial.timeControlId,
    initial_ms: initial.initialMs,
    increment_ms: initial.incrementMs,
    white_user_id: initial.white.uid,
    black_user_id: initial.black.uid,
    white_rating_snapshot: 1650,
    black_rating_snapshot: 1640,
    fen: move2.state.fen,
    pgn: move2.state.pgn,
    turn: 'w',
    status: 'active',
    move_seq: 2,
    fen_history: move2.state.fenHistory,
    white_remaining_ms: move2.state.whiteRemainingMs,
    black_remaining_ms: move2.state.blackRemainingMs,
    last_move_at: new Date(1_700_000_002_000).toISOString(),
    started_at: new Date(initial.startedAtMs).toISOString(),
  });
  assert.equal(slimBeforeMove3.moves.length, 0);

  const move3 = validateAndApplyMove(slimBeforeMove3, 'white-uid-1', { from: 'c2', to: 'c4', expectedSeq: 2 }, 1_700_000_003_000);
  assert.equal(move3.ok, true);
  assert.equal(move3.state.pgn, '1. d4 d5 2. c4');
});

test('V9.0 adaptive quality controller, tier resolution, and animation presets behave deterministically', () => {
  assert.equal(normalizeGraphicsPreset(undefined), 'auto');
  assert.equal(normalizeGraphicsPreset('cinematic'), 'ultra');
  assert.equal(detectInitialAutoTier({ isSoftwareGl: true }), 'low');
  assert.equal(detectInitialAutoTier({ deviceMemoryGb: 2, hardwareConcurrency: 4 }), 'low');
  assert.equal(detectInitialAutoTier({ isMobileViewport: true, deviceMemoryGb: 8, hardwareConcurrency: 8 }), 'medium');
  assert.equal(detectInitialAutoTier({ deviceMemoryGb: 8, hardwareConcurrency: 8, isMobileViewport: false }), 'high');
  assert.equal(resolveGraphicsTier('auto', 'high', true), 'low');
  assert.equal(resolveGraphicsTier('ultra', 'medium', false), 'ultra');

  assert.equal(getAnimationPresetFromSpeed(0), 'instant');
  assert.equal(getAnimationPresetFromSpeed(1.5), 'fast');
  assert.equal(getAnimationPresetFromSpeed(1.0), 'standard');
  assert.equal(getAnimationPresetFromSpeed(0.65), 'cinematic');
  assert.equal(getSpeedFromAnimationPreset('fast'), 1.5);
  assert.equal(computeMoveAnimationDurationSec(1.5, true, 'normal'), 0);
  assert.equal(computeMoveAnimationDurationSec(0, false, 'capture'), 0);
  assert.ok(computeMoveAnimationDurationSec(1.5, false, 'normal') < computeMoveAnimationDurationSec(0.65, false, 'normal'));

  const controller = new AdaptiveQualityController('high', 5000);
  // 2 consecutive slow windows past cooldown steps down high -> medium
  assert.equal(controller.evaluateSample(34, 24, 10_000, false), null);
  assert.equal(controller.evaluateSample(36, 24, 11_000, false), 'medium');
  // Within cooldown -> no further change
  assert.equal(controller.evaluateSample(40, 24, 12_000, false), null);
  // After cooldown, 4 consecutive fast windows steps up medium -> high
  assert.equal(controller.evaluateSample(9, 30, 18_000, false), null);
  assert.equal(controller.evaluateSample(9, 30, 18_500, false), null);
  assert.equal(controller.evaluateSample(9, 30, 19_000, false), null);
  assert.equal(controller.evaluateSample(9, 30, 19_500, false), 'high');
});

test('V9.0 Three.js geometry merging and O(1) board picking produce exact valid results', () => {
  clearPieceCaches();
  const pieceTypes = ['p', 'r', 'n', 'b', 'q', 'k'] as const;
  const lods = ['low', 'medium', 'high'] as const;
  for (const lod of lods) {
    for (const type of pieceTypes) {
      const merged = getPieceMergedGeometries(type, 'sovereign', lod);
      assert.ok(merged.bodyGeo.getAttribute('position').count > 0, `Expected non-empty bodyGeo for ${type}/${lod}`);
      assert.ok(merged.accentGeo && merged.accentGeo.getAttribute('position').count > 0);
    }
  }
  // Cache hit returns exact same object reference
  const hitA = getPieceMergedGeometries('q', 'obsidian', 'medium');
  const hitB = getPieceMergedGeometries('q', 'obsidian', 'medium');
  assert.equal(hitA, hitB);
  clearPieceCaches();

  // O(1) picking maps all 64 square centers back to their exact algebraic names
  for (let file = 0; file < 8; file++) {
    for (let rank = 0; rank < 8; rank++) {
      const pos = squareToWorldPos(file, rank);
      const picked = getSquareFromWorldPoint(pos.x, pos.z);
      const expected = `${'abcdefgh'[file]}${rank + 1}`;
      assert.equal(picked, expected);
    }
  }
  assert.equal(getSquareFromWorldPoint(12, 0), null);
  assert.equal(getSquareFromWorldPoint(0, -12), null);
});

test('V9.0 worker lifecycle, lightweight Stockfish check, and metadata invariants hold', () => {
  const controller = new BotWorkerController();
  assert.equal(controller.isRunning(), false);
  controller.cancelPending();
  controller.terminate();
  assert.equal(controller.isRunning(), false);

  assert.equal(isLightweightStockfishReady(), true);

  const metadataRaw = fs.readFileSync('metadata.json', 'utf8');
  const metadata = JSON.parse(metadataRaw) as { name: string; description: string };
  assert.equal(metadata.name, 'ROYAL CHESS');
  assert.match(metadata.description, /V9\.0/);
});

