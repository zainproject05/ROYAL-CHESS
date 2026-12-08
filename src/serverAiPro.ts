import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import { createRequire } from 'module';
import { Chess } from 'chess.js';
import { GoogleGenAI, Type } from '@google/genai';
import { getSupabaseAdmin, verifySupabaseUserFromAuthHeader } from './backend/supabaseAdmin';
import type {
  AiProLevelId,
  EngineAnalysisResult,
  MateSequenceResult,
  MultiPvCandidate,
  PieceColor,
} from './shared/chessTypes';
import { AI_PRO_LEVELS } from './shared/catalog';
import {
  analyzePositionalMetrics,
  buildVerifiedExplanation,
  classifyMultiPvMove,
  cpToWinProbability,
  detectForcedMateInMoves,
  detectTacticalPatterns,
  uciLineToSan,
  validateFenStrict,
} from './shared/tacticsAndPositional';

const require = createRequire(import.meta.url);

// Server-only cryptographic session signing secret (configured via AI_PRO_SESSION_SECRET in prod)
const SESSION_SECRET =
  process.env.AI_PRO_SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

// SHA-256 digest of initial bootstrap passcode (used ONLY when AI_PRO_ACCESS_PASSCODE env var is unset)
const INITIAL_BOOTSTRAP_DIGEST_HEX =
  'a44e8a306215b87f95886493c468f3e86032a0c619a11822bd96cfdab168462d';

const SESSION_TTL_MS = 45 * 60 * 1000; // 45 minutes
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 5 * 60 * 1000; // 5 minutes

interface MemorySession {
  tokenHash: string;
  userId: string | null;
  expiresAtMs: number;
  revoked: boolean;
}

const memorySessions = new Map<string, MemorySession>();
const memoryAttempts = new Map<string, { failures: number; lockedUntilMs: number; lastMs: number }>();
const aiProRateBuckets = new Map<string, number[]>();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function checkAiRateLimit(bucket: string, subject: string, maxRequests: number, windowMs: number): boolean {
  const key = `${bucket}:${subject}`;
  const now = Date.now();
  const prev = aiProRateBuckets.get(key) || [];
  const active = prev.filter((ts) => now - ts < windowMs);
  if (active.length >= maxRequests) {
    aiProRateBuckets.set(key, active);
    return false;
  }
  active.push(now);
  if (aiProRateBuckets.size > 2000) {
    const firstKey = aiProRateBuckets.keys().next().value;
    if (firstKey) aiProRateBuckets.delete(firstKey);
  }
  aiProRateBuckets.set(key, active);
  return true;
}

export function resolveStockfishEnginePath(): string | null {
  const candidates: string[] = [];

  try {
    const stockfishMod = require('stockfish') as { findEngine?: (flavor: string) => string };
    if (typeof stockfishMod?.findEngine === 'function') {
      const p = stockfishMod.findEngine('lite-single');
      if (p) candidates.push(p);
    }
  } catch {
    // Fallback to explicit paths below when bundled by esbuild/Netlify
  }

  try {
    const pkgDir = path.dirname(require.resolve('stockfish/package.json'));
    candidates.push(path.join(pkgDir, 'bin', 'stockfish-19-lite-single.js'));
  } catch {
    // Ignore resolve miss
  }

  const moduleDir = (() => {
    try {
      return path.dirname(fileURLToPath(import.meta.url));
    } catch {
      return process.cwd();
    }
  })();

  candidates.push(
    path.resolve(process.cwd(), 'node_modules/stockfish/bin/stockfish-19-lite-single.js'),
    path.resolve('/var/task/node_modules/stockfish/bin/stockfish-19-lite-single.js'),
    path.resolve(moduleDir, '../node_modules/stockfish/bin/stockfish-19-lite-single.js'),
    path.resolve(moduleDir, '../../node_modules/stockfish/bin/stockfish-19-lite-single.js')
  );

  for (const candidate of candidates) {
    try {
      if (candidate && fs.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export function isServerStockfishReady(): boolean {
  return resolveStockfishEnginePath() !== null;
}

function sha256Buffer(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf-8').digest();
}

function hashSessionToken(rawToken: string): string {
  return crypto.createHmac('sha256', SESSION_SECRET).update(rawToken).digest('hex');
}

export function verifyUniversalPasscode(submitted: string): boolean {
  const clean = String(submitted || '').trim();
  if (!clean) return false;
  const submittedDigest = sha256Buffer(clean);
  const envPasscode = (process.env.AI_PRO_ACCESS_PASSCODE || '').trim();
  const expectedDigest = envPasscode
    ? sha256Buffer(envPasscode)
    : Buffer.from(INITIAL_BOOTSTRAP_DIGEST_HEX, 'hex');
  if (submittedDigest.length !== expectedDigest.length) return false;
  return crypto.timingSafeEqual(submittedDigest, expectedDigest);
}

async function createAiProSession(userId: string | null, fingerprint: string): Promise<{
  token: string;
  expiresAtMs: number;
}> {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(token);
  const expiresAtMs = Date.now() + SESSION_TTL_MS;

  memorySessions.set(tokenHash, {
    tokenHash,
    userId,
    expiresAtMs,
    revoked: false,
  });

  const admin = getSupabaseAdmin();
  if (admin) {
    await admin.from('ai_pro_sessions').insert({
      user_id: userId,
      token_hash: tokenHash,
      client_fingerprint: fingerprint.slice(0, 128),
      expires_at: new Date(expiresAtMs).toISOString(),
    });
  }

  return { token, expiresAtMs };
}

async function verifyAiProToken(
  rawToken: string | undefined,
  expectedUserId: string | null
): Promise<{ valid: boolean; expiresAtMs: number | null }> {
  const token = String(rawToken || '').trim();
  if (!token) return { valid: false, expiresAtMs: null };
  const tokenHash = hashSessionToken(token);
  const now = Date.now();

  const mem = memorySessions.get(tokenHash);
  if (mem) {
    if (mem.revoked || mem.expiresAtMs <= now) {
      memorySessions.delete(tokenHash);
      return { valid: false, expiresAtMs: null };
    }
    if (mem.userId && expectedUserId && mem.userId !== expectedUserId) {
      return { valid: false, expiresAtMs: null };
    }
    return { valid: true, expiresAtMs: mem.expiresAtMs };
  }

  const admin = getSupabaseAdmin();
  if (admin) {
    const { data } = await admin
      .from('ai_pro_sessions')
      .select('user_id, expires_at, revoked_at')
      .eq('token_hash', tokenHash)
      .maybeSingle();

    if (!data || data.revoked_at) return { valid: false, expiresAtMs: null };
    const expMs = Date.parse(String(data.expires_at));
    if (!Number.isFinite(expMs) || expMs <= now) return { valid: false, expiresAtMs: null };
    if (data.user_id && expectedUserId && String(data.user_id) !== expectedUserId) {
      return { valid: false, expiresAtMs: null };
    }
    memorySessions.set(tokenHash, {
      tokenHash,
      userId: data.user_id ? String(data.user_id) : null,
      expiresAtMs: expMs,
      revoked: false,
    });
    return { valid: true, expiresAtMs: expMs };
  }

  return { valid: false, expiresAtMs: null };
}

async function revokeAiProToken(rawToken: string | undefined): Promise<void> {
  const token = String(rawToken || '').trim();
  if (!token) return;
  const tokenHash = hashSessionToken(token);
  memorySessions.delete(tokenHash);
  const admin = getSupabaseAdmin();
  if (admin) {
    await admin
      .from('ai_pro_sessions')
      .update({ revoked_at: new Date().toISOString() })
      .eq('token_hash', tokenHash);
  }
}

function normalizeClientIp(raw?: string): string {
  const first = String(raw || 'local')
    .split(',')[0]
    .trim()
    .slice(0, 64);
  return first || 'local';
}

async function checkActiveMatchGuard(userId: string | null): Promise<{ blocked: boolean; reason?: string }> {
  if (!userId || !UUID_REGEX.test(userId)) return { blocked: false };
  const admin = getSupabaseAdmin();
  if (!admin) return { blocked: false };

  const { data: activeGames } = await admin
    .from('games')
    .select('id, mode, ai_assisted_consent')
    .eq('status', 'active')
    .or(`white_user_id.eq.${userId},black_user_id.eq.${userId}`)
    .limit(5);

  for (const g of activeGames || []) {
    const consent = (g.ai_assisted_consent || {}) as { white?: boolean; black?: boolean };
    const mutualConsent = Boolean(consent.white) && Boolean(consent.black);
    if (g.mode !== 'ai_assisted' || !mutualConsent) {
      return {
        blocked: true,
        reason:
          'Live AI PRO assistance is disabled during standard competitive or human-only online matches. Use Post-Match Review or AI-Assisted Private Room with mutual consent.',
      };
    }
  }
  return { blocked: false };
}

export async function runStockfishNode(params: {
  fen: string;
  level: AiProLevelId;
  multiPv?: number;
  customDepth?: number;
  customTimeMs?: number;
}): Promise<EngineAnalysisResult> {
  const valid = validateFenStrict(params.fen);
  if (!valid.valid) {
    throw new Error(valid.error || 'Invalid FEN position.');
  }

  const chess = new Chess(params.fen);
  const turn = chess.turn() as PieceColor;
  const spec = AI_PRO_LEVELS.find((l) => l.id === params.level) || AI_PRO_LEVELS[1];
  const multiPv = Math.max(1, Math.min(5, params.multiPv ?? spec.multiPv));
  const depth = Math.max(4, Math.min(36, params.customDepth ?? spec.targetDepth));
  const movetime = Math.max(150, Math.min(12000, params.customTimeMs ?? spec.maxTimeMs));

  const startMs = Date.now();
  const enginePath = resolveStockfishEnginePath();
  if (!enginePath) {
    throw new Error('Stockfish NNUE binary could not be located on server runtime.');
  }

  return new Promise<EngineAnalysisResult>((resolve, reject) => {
    const pvMap = new Map<
      number,
      {
        multipv: number;
        depth: number;
        cp: number;
        mate: number | null;
        nodes: number;
        nps: number;
        timeMs: number;
        pvUci: string[];
      }
    >();
    let settled = false;
    let readySent = false;
    let stdoutBuf = '';
    const child = spawn(process.execPath, [enginePath], { stdio: ['pipe', 'pipe', 'pipe'] });

    const sendCmd = (cmd: string) => {
      try {
        if (!child.killed && child.stdin.writable) {
          child.stdin.write(`${cmd}\n`);
        }
      } catch {
        // Ignore teardown pipe close
      }
    };

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      try {
        sendCmd('quit');
        child.kill('SIGTERM');
      } catch {
        // Ignore cleanup
      }
      if (err) {
        reject(err);
        return;
      }

      const rawList = Array.from(pvMap.values()).sort((a, b) => a.multipv - b.multipv);
      const best = rawList[0];
      const bestCp = best?.cp ?? 0;
      const bestMate = best?.mate ?? null;

      const candidates: MultiPvCandidate[] = [];
      for (const item of rawList) {
        const firstUci = item.pvUci[0];
        if (!firstUci || firstUci.length < 4) continue;
        const sanList = uciLineToSan(params.fen, item.pvUci);
        const san = sanList[0];
        if (!san) continue;
        const from = firstUci.slice(0, 2);
        const to = firstUci.slice(2, 4);
        const promotion =
          firstUci.length >= 5 ? (firstUci[4].toLowerCase() as 'q' | 'r' | 'b' | 'n') : undefined;
        const classification = classifyMultiPvMove(item, bestCp, bestMate);
        const winProb = cpToWinProbability(item.cp, item.mate);

        const riskTags: string[] = [];
        const strategicTags: string[] = [];
        if (item.mate !== null && item.mate > 0) strategicTags.push(`Mate in ${item.mate}`);
        else if (classification === 'best') strategicTags.push('Top NNUE Line');
        else if (classification === 'safe_defensive') strategicTags.push('Solid Alternative');
        if (classification === 'risky' || classification === 'losing') riskTags.push('Eval Drop');
        if (san.includes('+')) strategicTags.push('Check');
        if (san.includes('x')) strategicTags.push('Capture');

        candidates.push({
          multipv: item.multipv,
          uci: firstUci,
          from,
          to,
          promotion,
          san,
          cp: item.cp,
          mate: item.mate,
          winProbability: winProb,
          depth: item.depth,
          nodes: item.nodes,
          nps: item.nps,
          timeMs: item.timeMs,
          pvUci: item.pvUci,
          pvSan: sanList,
          classification,
          riskTags,
          strategicTags,
        });
      }

      let mateSequence: MateSequenceResult = {
        found: false,
        mateIn: null,
        attackerColor: turn,
        pvSan: [],
        pvUci: [],
        lines: [],
        message: 'No forced checkmate found within the current search limits.',
      };

      const matingCandidate = candidates.find((c) => c.mate !== null && c.mate > 0);
      if (matingCandidate && matingCandidate.mate !== null) {
        const sim = new Chess(params.fen);
        const lines: MateSequenceResult['lines'] = [];
        matingCandidate.pvUci.forEach((uci, idx) => {
          if (uci.length < 4) return;
          const moverColor = sim.turn() as PieceColor;
          try {
            const m = sim.move({
              from: uci.slice(0, 2),
              to: uci.slice(2, 4),
              promotion: uci.length >= 5 ? (uci[4].toLowerCase() as 'q' | 'r' | 'b' | 'n') : undefined,
            });
            if (m) {
              lines.push({
                ply: idx + 1,
                color: moverColor,
                san: m.san,
                uci,
                fen: sim.fen(),
                isForcedReply: moverColor !== turn,
              });
            }
          } catch {
            // Stop at PV end
          }
        });

        mateSequence = {
          found: true,
          mateIn: matingCandidate.mate,
          attackerColor: turn,
          pvSan: matingCandidate.pvSan,
          pvUci: matingCandidate.pvUci,
          lines,
          message: `Forced Checkmate in ${matingCandidate.mate} move${matingCandidate.mate > 1 ? 's' : ''}!`,
        };
      } else {
        const det = detectForcedMateInMoves(params.fen, 3);
        if (det.found && det.mateIn !== null) {
          mateSequence = {
            found: true,
            mateIn: det.mateIn,
            attackerColor: turn,
            pvSan: det.pvSan,
            pvUci: det.pvUci,
            lines: [],
            message: `Forced Checkmate in ${det.mateIn} move${det.mateIn > 1 ? 's' : ''}!`,
          };
        }
      }

      const evalCpSide = best ? (best.mate !== null ? (best.mate > 0 ? 10000 : -10000) : best.cp) : 0;
      const evalCpWhite = turn === 'w' ? evalCpSide : -evalCpSide;
      const winChanceWhite = cpToWinProbability(
        evalCpWhite,
        bestMate !== null ? (turn === 'w' ? bestMate : -bestMate) : null
      );
      const drawChance =
        bestMate !== null ? 0 : Math.max(4, Math.round((1 - Math.abs(winChanceWhite - 50) / 50) * 28));
      const adjW = Math.round(winChanceWhite * (1 - drawChance / 100));
      const adjB = Math.max(0, 100 - drawChance - adjW);

      resolve({
        requestId: `srv_${Date.now()}`,
        fen: params.fen,
        turn,
        level: params.level,
        achievedDepth: best?.depth ?? 0,
        elapsedMs: Date.now() - startMs,
        nodes: best?.nodes ?? 0,
        nps: best?.nps ?? 0,
        engineBackend: 'stockfish_19_server',
        candidates,
        mateSequence,
        evalCpWhite,
        winChanceWhite: adjW,
        drawChance,
        winChanceBlack: adjB,
        timestampMs: Date.now(),
      });
    };

    const handleLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line || settled) return;
      if (line === 'uciok' && !readySent) {
        readySent = true;
        sendCmd(`setoption name MultiPV value ${multiPv}`);
        sendCmd('isready');
      } else if (line === 'readyok') {
        sendCmd(`position fen ${params.fen}`);
        sendCmd(`go depth ${depth} movetime ${movetime}`);
      } else if (line.startsWith('info ') && line.includes(' pv ')) {
        const depthMatch = line.match(/\bdepth (\d+)/);
        const mpvMatch = line.match(/\bmultipv (\d+)/);
        const cpMatch = line.match(/\bscore cp (-?\d+)/);
        const mateMatch = line.match(/\bscore mate (-?\d+)/);
        const nodesMatch = line.match(/\bnodes (\d+)/);
        const npsMatch = line.match(/\bnps (\d+)/);
        const timeMatch = line.match(/\btime (\d+)/);
        const pvIdx = line.indexOf(' pv ');
        if (pvIdx !== -1 && (cpMatch || mateMatch)) {
          const pvUci = line.slice(pvIdx + 4).trim().split(/\s+/).filter(Boolean);
          const multipv = mpvMatch ? Number(mpvMatch[1]) : 1;
          pvMap.set(multipv, {
            multipv,
            depth: depthMatch ? Number(depthMatch[1]) : 1,
            cp: cpMatch ? Number(cpMatch[1]) : mateMatch && Number(mateMatch[1]) > 0 ? 10000 : -10000,
            mate: mateMatch ? Number(mateMatch[1]) : null,
            nodes: nodesMatch ? Number(nodesMatch[1]) : 0,
            nps: npsMatch ? Number(npsMatch[1]) : 0,
            timeMs: timeMatch ? Number(timeMatch[1]) : 0,
            pvUci,
          });
        }
      } else if (line.startsWith('bestmove ')) {
        finish();
      }
    };

    child.stdout.on('data', (chunk: Buffer | string) => {
      stdoutBuf += chunk.toString();
      const lines = stdoutBuf.split(/\r?\n/);
      stdoutBuf = lines.pop() || '';
      for (const l of lines) handleLine(l);
    });

    child.on('error', (err) => finish(err));
    child.on('exit', () => {
      if (!settled) {
        finish(pvMap.size > 0 ? undefined : new Error('Stockfish engine exited before completing search.'));
      }
    });

    const hardTimer = setTimeout(() => {
      sendCmd('stop');
      setTimeout(() => finish(), 200);
    }, movetime + 2500);

    sendCmd('uci');
  });
}

export interface AiProRequestContext {
  authHeader?: string;
  aiProToken?: string;
  clientIp?: string;
  body?: Record<string, unknown>;
}

export interface AiProHttpResponse {
  status: number;
  body: Record<string, unknown>;
}

export async function handleAiProStatus(ctx: AiProRequestContext): Promise<AiProHttpResponse> {
  const user = await verifySupabaseUserFromAuthHeader(ctx.authHeader);
  const ip = normalizeClientIp(ctx.clientIp);
  const subjectKey = user ? `uid:${user.id}` : `ip:${ip}`;
  const sessCheck = await verifyAiProToken(ctx.aiProToken, user?.id ?? null);

  let lockoutRemainingSec = 0;
  const now = Date.now();
  const memAtt = memoryAttempts.get(subjectKey);
  if (memAtt && memAtt.lockedUntilMs > now) {
    lockoutRemainingSec = Math.ceil((memAtt.lockedUntilMs - now) / 1000);
  }
  const admin = getSupabaseAdmin();
  if (admin && lockoutRemainingSec === 0) {
    const { data: dbAtt } = await admin
      .from('ai_pro_access_attempts')
      .select('locked_until')
      .eq('subject_key', subjectKey)
      .maybeSingle();
    if (dbAtt?.locked_until) {
      const lockedMs = Date.parse(String(dbAtt.locked_until));
      if (Number.isFinite(lockedMs) && lockedMs > now) {
        lockoutRemainingSec = Math.ceil((lockedMs - now) / 1000);
      }
    }
  }

  return {
    status: 200,
    body: {
      configured: true,
      unlocked: sessCheck.valid,
      expiresAtMs: sessCheck.expiresAtMs,
      lockoutRemainingSec,
    },
  };
}

export async function handleAiProUnlock(ctx: AiProRequestContext): Promise<AiProHttpResponse> {
  const user = await verifySupabaseUserFromAuthHeader(ctx.authHeader);
  const ip = normalizeClientIp(ctx.clientIp);
  const subjectKey = user ? `uid:${user.id}` : `ip:${ip}`;
  const now = Date.now();
  const admin = getSupabaseAdmin();

  let memAtt = memoryAttempts.get(subjectKey);
  if (admin) {
    const { data: dbAtt } = await admin
      .from('ai_pro_access_attempts')
      .select('*')
      .eq('subject_key', subjectKey)
      .maybeSingle();
    if (dbAtt?.locked_until && Date.parse(String(dbAtt.locked_until)) > now) {
      const waitSec = Math.ceil((Date.parse(String(dbAtt.locked_until)) - now) / 1000);
      return {
        status: 429,
        body: {
          error: `Too many failed attempts. Locked for ${waitSec}s.`,
          lockoutRemainingSec: waitSec,
        },
      };
    }
    if (dbAtt) {
      memAtt = {
        failures: Number(dbAtt.failures ?? 0),
        lockedUntilMs: dbAtt.locked_until ? Date.parse(String(dbAtt.locked_until)) : 0,
        lastMs: dbAtt.last_attempt_at ? Date.parse(String(dbAtt.last_attempt_at)) : now,
      };
    }
  }

  if (memAtt && memAtt.lockedUntilMs > now) {
    const waitSec = Math.ceil((memAtt.lockedUntilMs - now) / 1000);
    return {
      status: 429,
      body: {
        error: `Too many failed attempts. Locked for ${waitSec}s.`,
        lockoutRemainingSec: waitSec,
      },
    };
  }

  if (!memAtt || now - memAtt.lastMs > 15 * 60 * 1000) {
    memAtt = { failures: 0, lockedUntilMs: 0, lastMs: now };
  }

  const submittedPasscode = String(ctx.body?.passcode || '');
  if (!verifyUniversalPasscode(submittedPasscode)) {
    memAtt.failures += 1;
    memAtt.lastMs = now;
    if (memAtt.failures >= MAX_FAILED_ATTEMPTS) {
      memAtt.lockedUntilMs = now + LOCKOUT_DURATION_MS;
    }
    memoryAttempts.set(subjectKey, memAtt);

    if (admin) {
      await admin.from('ai_pro_access_attempts').upsert({
        subject_key: subjectKey,
        failures: memAtt.failures,
        locked_until: memAtt.lockedUntilMs > now ? new Date(memAtt.lockedUntilMs).toISOString() : null,
        last_attempt_at: new Date(now).toISOString(),
      });
    }

    const remaining = Math.max(0, MAX_FAILED_ATTEMPTS - memAtt.failures);
    return {
      status: 401,
      body: {
        error:
          memAtt.lockedUntilMs > now
            ? 'Invalid passcode. Temporary 5-minute security lockout activated.'
            : `Invalid passcode. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining before lockout.`,
        lockoutRemainingSec: memAtt.lockedUntilMs > now ? Math.ceil(LOCKOUT_DURATION_MS / 1000) : 0,
      },
    };
  }

  memoryAttempts.delete(subjectKey);
  if (admin) {
    await admin.from('ai_pro_access_attempts').delete().eq('subject_key', subjectKey);
  }

  const session = await createAiProSession(user?.id ?? null, ip);
  return {
    status: 200,
    body: {
      ok: true,
      token: session.token,
      expiresAtMs: session.expiresAtMs,
    },
  };
}

export async function handleAiProLock(ctx: AiProRequestContext): Promise<AiProHttpResponse> {
  await revokeAiProToken(ctx.aiProToken);
  return { status: 200, body: { ok: true } };
}

export async function handleAiProAnalyze(ctx: AiProRequestContext): Promise<AiProHttpResponse> {
  const user = await verifySupabaseUserFromAuthHeader(ctx.authHeader);
  const sess = await verifyAiProToken(ctx.aiProToken, user?.id ?? null);
  if (!sess.valid) {
    return { status: 403, body: { error: 'AI PRO session expired or invalid.' } };
  }
  const rateSubject = user ? `uid:${user.id}` : `ip:${normalizeClientIp(ctx.clientIp)}`;
  if (!checkAiRateLimit('analyze', rateSubject, 25, 60_000)) {
    return { status: 429, body: { error: 'Analysis rate limit reached. Please wait a few seconds.' } };
  }
  const guard = await checkActiveMatchGuard(user?.id ?? null);
  if (guard.blocked) {
    return { status: 403, body: { error: guard.reason || 'AI PRO disabled during active ranked match.' } };
  }

  const fen = String(ctx.body?.fen || '');
  const level = Math.max(1, Math.min(5, Number(ctx.body?.level || 2))) as AiProLevelId;
  const multiPv = ctx.body?.multiPv ? Number(ctx.body.multiPv) : undefined;
  const customDepth = ctx.body?.customDepth ? Number(ctx.body.customDepth) : undefined;
  const customTimeMs = ctx.body?.customTimeMs ? Number(ctx.body.customTimeMs) : undefined;

  try {
    const result = await runStockfishNode({ fen, level, multiPv, customDepth, customTimeMs });
    return { status: 200, body: result as unknown as Record<string, unknown> };
  } catch (err) {
    return { status: 400, body: { error: err instanceof Error ? err.message : 'Engine analysis failed.' } };
  }
}

export async function handleAiProTablebase(ctx: AiProRequestContext): Promise<AiProHttpResponse> {
  const user = await verifySupabaseUserFromAuthHeader(ctx.authHeader);
  const sess = await verifyAiProToken(ctx.aiProToken, user?.id ?? null);
  if (!sess.valid) return { status: 403, body: { error: 'AI PRO session expired or invalid.' } };
  const rateSubject = user ? `uid:${user.id}` : `ip:${normalizeClientIp(ctx.clientIp)}`;
  if (!checkAiRateLimit('tablebase', rateSubject, 20, 60_000)) {
    return { status: 429, body: { error: 'Tablebase query rate limit reached.' } };
  }
  const guard = await checkActiveMatchGuard(user?.id ?? null);
  if (guard.blocked) return { status: 403, body: { error: guard.reason } };

  const fen = String(ctx.body?.fen || '');
  const valid = validateFenStrict(fen);
  if (!valid.valid) return { status: 400, body: { error: valid.error } };

  const pieceCount = (fen.split(' ')[0].match(/[pnbrqkPNBRQK]/g) || []).length;
  if (pieceCount > 7) {
    return {
      status: 200,
      body: {
        available: false,
        note: `Position has ${pieceCount} pieces. Syzygy tablebases support up to 7 pieces.`,
      },
    };
  }

  try {
    const url = `https://tablebase.lichess.ovh/standard?fen=${encodeURIComponent(fen)}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    const tbRes = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);
    if (!tbRes.ok) {
      return { status: 200, body: { available: false, note: 'Tablebase lookup returned non-OK status.' } };
    }
    const data = (await tbRes.json()) as {
      category?: string;
      wdl?: number;
      dtm?: number | null;
      dtz?: number | null;
      moves?: Array<{ san?: string; uci?: string }>;
    };
    return {
      status: 200,
      body: {
        available: true,
        category: data.category,
        wdl: data.wdl,
        dtm: data.dtm ?? null,
        dtz: data.dtz ?? null,
        bestMoveSan: data.moves?.[0]?.san,
        bestMoveUci: data.moves?.[0]?.uci,
      },
    };
  } catch {
    return {
      status: 200,
      body: {
        available: false,
        note: 'Syzygy remote lookup unavailable offline; using Stockfish NNUE evaluation.',
      },
    };
  }
}

export async function handleAiProExplain(ctx: AiProRequestContext): Promise<AiProHttpResponse> {
  const user = await verifySupabaseUserFromAuthHeader(ctx.authHeader);
  const sess = await verifyAiProToken(ctx.aiProToken, user?.id ?? null);
  if (!sess.valid) return { status: 403, body: { error: 'AI PRO session expired or invalid.' } };
  const rateSubject = user ? `uid:${user.id}` : `ip:${normalizeClientIp(ctx.clientIp)}`;
  if (!checkAiRateLimit('explain', rateSubject, 20, 60_000)) {
    return { status: 429, body: { error: 'Coach explanation rate limit reached.' } };
  }
  const guard = await checkActiveMatchGuard(user?.id ?? null);
  if (guard.blocked) return { status: 403, body: { error: guard.reason } };

  const fen = String(ctx.body?.fen || '');
  const lang = ctx.body?.lang === 'id' ? 'id' : 'en';
  const mode = ctx.body?.mode === 'gm' ? 'gm' : 'quick';
  const candidate = ctx.body?.candidate as MultiPvCandidate | undefined;
  if (!candidate || !validateFenStrict(fen).valid) {
    return { status: 400, body: { error: 'Valid FEN and Stockfish candidate required.' } };
  }

  const tactics = detectTacticalPatterns(fen);
  const metrics = analyzePositionalMetrics(fen, new Chess(fen).turn() as PieceColor);
  const deterministic = buildVerifiedExplanation({ candidate, tactics, metrics, lang, mode });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return { status: 200, body: { explanation: deterministic, source: 'engine_verified' } };
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const prompt = [
      `Role: Chess Grandmaster Coach for Royal Chess. Language: ${lang === 'id' ? 'Indonesian (formal clear)' : 'English'}.`,
      `Style: ${mode === 'quick' ? 'Concise 2-sentence explanation' : 'Detailed Grandmaster strategic & tactical breakdown (3-4 sentences)'}.`,
      `CRITICAL RULE: ONLY explain the verified Stockfish engine move and line below. NEVER invent alternative moves or contradict the evaluation.`,
      `FEN: ${fen}`,
      `Verified Best Move: ${candidate.san} (UCI ${candidate.uci})`,
      `Evaluation: ${candidate.mate !== null ? `Mate in ${candidate.mate}` : `${(candidate.cp / 100).toFixed(2)} pawns`}, Win Prob: ${candidate.winProbability}%`,
      `Principal Variation: ${candidate.pvSan.slice(0, 6).join(' ')}`,
      `Detected Patterns: ${tactics.slice(0, 4).map((t) => (lang === 'id' ? t.labelId : t.label)).join('; ') || 'None'}`,
      `Positional Summary: ${lang === 'id' ? metrics.summaryId : metrics.summary}`,
    ].join('\n');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
    });
    const text = response.text?.trim();
    return {
      status: 200,
      body: {
        explanation: text || deterministic,
        source: text ? 'gemini_coach_verified' : 'engine_verified',
      },
    };
  } catch {
    return { status: 200, body: { explanation: deterministic, source: 'engine_verified' } };
  }
}

export async function handleAiProVision(ctx: AiProRequestContext): Promise<AiProHttpResponse> {
  const user = await verifySupabaseUserFromAuthHeader(ctx.authHeader);
  const sess = await verifyAiProToken(ctx.aiProToken, user?.id ?? null);
  if (!sess.valid) return { status: 403, body: { error: 'AI PRO session expired or invalid.' } };
  const rateSubject = user ? `uid:${user.id}` : `ip:${normalizeClientIp(ctx.clientIp)}`;
  if (!checkAiRateLimit('vision', rateSubject, 10, 60_000)) {
    return { status: 429, body: { error: 'AI Vision rate limit reached. Please wait a minute.' } };
  }
  const guard = await checkActiveMatchGuard(user?.id ?? null);
  if (guard.blocked) return { status: 403, body: { error: guard.reason } };

  const imageDataUrl = String(ctx.body?.imageDataUrl || '');
  const turn = ctx.body?.turn === 'b' ? 'b' : 'w';
  const match = imageDataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match || match[2].length > 5_500_000) {
    return { status: 400, body: { error: 'Provide a valid PNG/JPEG/WEBP board crop under 4MB.' } };
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return {
      status: 503,
      body: {
        error: 'Cloud Vision model is not configured on this server. Use manual board editor or FEN/PGN import.',
      },
    };
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        { inlineData: { mimeType: match[1], data: match[2] } },
        {
          text: 'Inspect this cropped 8x8 chessboard (top row = rank 8 from a8..h8, bottom row = rank 1 from a1..h1 unless clearly flipped). Classify each of the 64 squares using one of: empty, wP, wN, wB, wR, wQ, wK, bP, bN, bB, bR, bQ, bK. Also list any uncertain square coordinates (e.g. e4) where glare, blur, or angle reduces certainty.',
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            rows: {
              type: Type.ARRAY,
              items: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            uncertainSquares: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            confidence: { type: Type.NUMBER },
          },
          required: ['rows', 'uncertainSquares', 'confidence'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}') as {
      rows?: string[][];
      uncertainSquares?: string[];
      confidence?: number;
    };

    if (!Array.isArray(parsed.rows) || parsed.rows.length !== 8) {
      return { status: 422, body: { error: 'Vision output did not form a valid 8x8 board.' } };
    }

    const mapCodeToFenChar: Record<string, string> = {
      wP: 'P', wN: 'N', wB: 'B', wR: 'R', wQ: 'Q', wK: 'K',
      bP: 'p', bN: 'n', bB: 'b', bR: 'r', bQ: 'q', bK: 'k',
    };

    const fenRanks = parsed.rows.map((row) => {
      let out = '';
      let emptyRun = 0;
      for (let c = 0; c < 8; c++) {
        const cell = row[c] || 'empty';
        const ch = mapCodeToFenChar[cell];
        if (!ch) {
          emptyRun++;
        } else {
          if (emptyRun > 0) {
            out += String(emptyRun);
            emptyRun = 0;
          }
          out += ch;
        }
      }
      if (emptyRun > 0) out += String(emptyRun);
      return out || '8';
    });

    const fen = `${fenRanks.join('/')} ${turn} KQkq - 0 1`;
    return {
      status: 200,
      body: {
        rows: parsed.rows,
        fen,
        valid: validateFenStrict(fen).valid,
        uncertainSquares: Array.isArray(parsed.uncertainSquares) ? parsed.uncertainSquares : [],
        confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.75,
      },
    };
  } catch (err) {
    return { status: 500, body: { error: err instanceof Error ? err.message : 'Vision scan failed.' } };
  }
}
