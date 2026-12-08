import { Chess, type Square } from 'chess.js';
import { getAccessToken } from './supabase';
import { AI_PRO_LEVELS } from '../shared/catalog';
import type {
  AiProLevelId,
  AiProSettings,
  EngineAnalysisResult,
  MateSequenceResult,
  MultiPvCandidate,
  OpponentReplyBranch,
  OpponentThreatReport,
  PieceColor,
  StrategicProfile,
} from '../shared/chessTypes';
import {
  analyzePositionalMetrics,
  buildVerifiedExplanation,
  classifyMultiPvMove,
  cpToWinProbability,
  detectForcedMateInMoves,
  detectTacticalPatterns,
  uciLineToSan,
  validateFenStrict,
} from '../shared/tacticsAndPositional';

export const DEFAULT_AI_PRO_SETTINGS: AiProSettings = {
  level: 2,
  multiPv: 4,
  customDepth: 16,
  customTimeMs: 1200,
  threads: 1,
  hashMb: 32,
  operationMode: 'smart_assist',
  guidanceLevel: 'standard',
  pacing: 'standard',
  strategicProfile: 'maximum_strength',
  showArrows: true,
  showGoldArrow: true,
  showGreenArrow: true,
  showBlueArrow: true,
  showRedArrow: true,
  showPurpleArrow: false,
  showEvalBar: true,
  autoAnalyze: true,
  explanationLanguage: 'en',
  voiceEnabled: false,
  voiceVolume: 0.8,
  voiceRate: 1.0,
};

export function selectCandidateByProfile(
  analysis: EngineAnalysisResult,
  profile: StrategicProfile
): MultiPvCandidate | null {
  const candidates = analysis.candidates;
  if (!candidates || candidates.length === 0) return null;
  const best = candidates[0];
  // Never override forced mate-in-N or maximum strength
  if (profile === 'maximum_strength' || (best.mate !== null && best.mate > 0)) {
    return best;
  }

  // Only consider alternatives strictly within 30cp of the best move so strength is never sacrificed
  const nearEqual = candidates.filter((c) => {
    if (c.mate !== null && c.mate <= 0) return false;
    return best.cp - c.cp <= 30;
  });
  if (nearEqual.length <= 1) return best;

  const scoreCandidate = (c: MultiPvCandidate): number => {
    let bonus = -(best.cp - c.cp) * 0.5;
    if (profile === 'tactical_dominator' || profile === 'aggressive_attacker') {
      if (c.san.includes('+')) bonus += 24;
      if (c.san.includes('x')) bonus += 16;
      if (c.promotion) bonus += 20;
    } else if (profile === 'defensive_specialist') {
      if (c.san === 'O-O' || c.san === 'O-O-O') bonus += 26;
      if (c.classification === 'safe_defensive') bonus += 18;
      if (!c.san.includes('x') && !c.riskTags.length) bonus += 10;
    } else if (profile === 'positional_master') {
      if (/[cde][3456]/.test(c.to)) bonus += 14;
      if (c.san === 'O-O') bonus += 16;
      if (c.classification === 'best' || c.classification === 'excellent') bonus += 12;
    } else if (profile === 'endgame_expert') {
      if (c.promotion) bonus += 32;
      if (c.san.startsWith('K')) bonus += 12;
      if (c.san.includes('x')) bonus += 10;
    }
    return bonus;
  };

  return [...nearEqual].sort((a, b) => scoreCandidate(b) - scoreCandidate(a))[0] ?? best;
}

interface RawPvInfo {
  multipv: number;
  depth: number;
  cp: number;
  mate: number | null;
  nodes: number;
  nps: number;
  timeMs: number;
  pvUci: string[];
}

interface PendingJob {
  requestId: string;
  fen: string;
  level: AiProLevelId;
  multiPv: number;
  depth: number;
  movetime: number;
  startMs: number;
  pvMap: Map<number, RawPvInfo>;
  onProgress?: (partial: EngineAnalysisResult) => void;
  resolve: (res: EngineAnalysisResult) => void;
  reject: (err: Error) => void;
  timerId: number | null;
}

function buildResultFromPvMap(params: {
  requestId: string;
  fen: string;
  level: AiProLevelId;
  startMs: number;
  pvMap: Map<number, RawPvInfo>;
  engineBackend: EngineAnalysisResult['engineBackend'];
}): EngineAnalysisResult {
  const { requestId, fen, level, startMs, pvMap, engineBackend } = params;
  const chess = new Chess(fen);
  const turn = chess.turn() as PieceColor;

  const rawList = Array.from(pvMap.values()).sort((a, b) => a.multipv - b.multipv);
  const best = rawList[0];
  const bestCp = best?.cp ?? 0;
  const bestMate = best?.mate ?? null;

  const candidates: MultiPvCandidate[] = [];
  for (const item of rawList) {
    const firstUci = item.pvUci[0];
    if (!firstUci || firstUci.length < 4) continue;
    const sanList = uciLineToSan(fen, item.pvUci);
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
    const sim = new Chess(fen);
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
        // Ignore end of PV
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
    // Quick deterministic check up to mate-in-2 in case shallow depth missed it
    const det = detectForcedMateInMoves(fen, 3);
    if (det.found && det.mateIn !== null) {
      const sim = new Chess(fen);
      const lines: MateSequenceResult['lines'] = [];
      det.pvUci.forEach((uci, idx) => {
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
          // Ignore
        }
      });
      mateSequence = {
        found: true,
        mateIn: det.mateIn,
        attackerColor: turn,
        pvSan: det.pvSan,
        pvUci: det.pvUci,
        lines,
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

  return {
    requestId,
    fen,
    turn,
    level,
    achievedDepth: best?.depth ?? 0,
    elapsedMs: Date.now() - startMs,
    nodes: best?.nodes ?? 0,
    nps: best?.nps ?? 0,
    engineBackend,
    candidates,
    mateSequence,
    evalCpWhite,
    winChanceWhite: adjW,
    drawChance,
    winChanceBlack: adjB,
    timestampMs: Date.now(),
  };
}

class StockfishService {
  private worker: Worker | null = null;
  private ready = false;
  private initPromise: Promise<boolean> | null = null;
  private currentJob: PendingJob | null = null;
  private activeRequestCounter = 0;
  private latestRequestId = '';
  private cache = new Map<string, EngineAnalysisResult>();
  private lastMultiPv = 0;

  private ensureWorker(): Promise<boolean> {
    if (this.worker && this.ready) return Promise.resolve(true);
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise<boolean>((resolve) => {
      if (typeof Worker === 'undefined') {
        resolve(false);
        return;
      }
      try {
        const w = new Worker('/stockfish/stockfish-19-lite-single.js');
        let settled = false;
        const timeout = window.setTimeout(() => {
          if (!settled) {
            settled = true;
            this.initPromise = null;
            resolve(false);
          }
        }, 7000);

        w.onmessage = (e: MessageEvent<string>) => {
          const line = String(e.data || '').trim();
          if (!line) return;
          if (line === 'uciok') {
            w.postMessage('isready');
            return;
          }
          if (line === 'readyok' && !settled) {
            settled = true;
            window.clearTimeout(timeout);
            this.worker = w;
            this.ready = true;
            resolve(true);
            return;
          }
          this.handleWorkerLine(line);
        };

        w.onerror = () => {
          if (!settled) {
            settled = true;
            window.clearTimeout(timeout);
            this.initPromise = null;
            resolve(false);
          }
          this.rejectCurrent('Stockfish worker error.');
        };

        w.postMessage('uci');
      } catch {
        this.initPromise = null;
        resolve(false);
      }
    });

    return this.initPromise;
  }

  private handleWorkerLine(line: string) {
    const job = this.currentJob;
    if (!job) return;

    if (line.startsWith('info ') && line.includes(' pv ')) {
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
        const depth = depthMatch ? Number(depthMatch[1]) : 1;
        job.pvMap.set(multipv, {
          multipv,
          depth,
          cp: cpMatch ? Number(cpMatch[1]) : mateMatch && Number(mateMatch[1]) > 0 ? 10000 : -10000,
          mate: mateMatch ? Number(mateMatch[1]) : null,
          nodes: nodesMatch ? Number(nodesMatch[1]) : 0,
          nps: npsMatch ? Number(npsMatch[1]) : 0,
          timeMs: timeMatch ? Number(timeMatch[1]) : 0,
          pvUci,
        });

        if (job.onProgress && multipv === 1 && depth >= 4 && job.requestId === this.latestRequestId) {
          job.onProgress(
            buildResultFromPvMap({
              requestId: job.requestId,
              fen: job.fen,
              level: job.level,
              startMs: job.startMs,
              pvMap: job.pvMap,
              engineBackend: 'stockfish_19_nnue_wasm',
            })
          );
        }
      }
    } else if (line.startsWith('bestmove ')) {
      this.finalizeCurrentJob();
    }
  }

  private finalizeCurrentJob() {
    const job = this.currentJob;
    if (!job) return;
    if (job.timerId !== null) window.clearTimeout(job.timerId);
    this.currentJob = null;

    const result = buildResultFromPvMap({
      requestId: job.requestId,
      fen: job.fen,
      level: job.level,
      startMs: job.startMs,
      pvMap: job.pvMap,
      engineBackend:
        job.requestId === this.latestRequestId ? 'stockfish_19_nnue_wasm' : 'cancelled',
    });

    if (job.requestId === this.latestRequestId && result.candidates.length > 0) {
      const cacheKey = `${job.fen}|${job.level}|${job.multiPv}|${job.depth}|${job.movetime}`;
      this.cache.set(cacheKey, result);
      if (this.cache.size > 60) {
        const firstKey = this.cache.keys().next().value;
        if (firstKey) this.cache.delete(firstKey);
      }
    }

    job.resolve(result);
  }

  private rejectCurrent(reason: string) {
    const job = this.currentJob;
    if (!job) return;
    if (job.timerId !== null) window.clearTimeout(job.timerId);
    this.currentJob = null;
    job.reject(new Error(reason));
  }

  stopCurrent() {
    if (this.worker && this.currentJob) {
      try {
        this.worker.postMessage('stop');
      } catch {
        // Ignore
      }
      this.finalizeCurrentJob();
    }
  }

  async analyze(params: {
    fen: string;
    settings: AiProSettings;
    aiProToken?: string | null;
    onProgress?: (partial: EngineAnalysisResult) => void;
  }): Promise<EngineAnalysisResult> {
    const { fen, settings, aiProToken, onProgress } = params;
    const valid = validateFenStrict(fen);
    if (!valid.valid) {
      throw new Error(valid.error || 'Invalid chess FEN position.');
    }

    const spec = AI_PRO_LEVELS.find((l) => l.id === settings.level) || AI_PRO_LEVELS[1];
    const multiPv = Math.max(1, Math.min(5, settings.multiPv || spec.multiPv));
    const depth = Math.max(4, Math.min(36, settings.customDepth || spec.targetDepth));
    const movetime = Math.max(200, Math.min(12000, settings.customTimeMs || spec.maxTimeMs));

    const requestId = `req_${++this.activeRequestCounter}_${Date.now()}`;
    this.latestRequestId = requestId;

    const cacheKey = `${fen}|${settings.level}|${multiPv}|${depth}|${movetime}`;
    const cached = this.cache.get(cacheKey);
    if (cached) {
      return { ...cached, requestId };
    }

    // Cancel any previous running search
    if (this.currentJob) {
      this.stopCurrent();
    }

    const workerOk = await this.ensureWorker();
    if (workerOk && this.worker) {
      // Check if superseded while awaiting worker init
      if (this.latestRequestId !== requestId) {
        return buildResultFromPvMap({
          requestId,
          fen,
          level: settings.level,
          startMs: Date.now(),
          pvMap: new Map(),
          engineBackend: 'cancelled',
        });
      }

      return new Promise<EngineAnalysisResult>((resolve, reject) => {
        const job: PendingJob = {
          requestId,
          fen,
          level: settings.level,
          multiPv,
          depth,
          movetime,
          startMs: Date.now(),
          pvMap: new Map(),
          onProgress,
          resolve,
          reject,
          timerId: window.setTimeout(() => {
            if (this.currentJob?.requestId === requestId) {
              this.worker?.postMessage('stop');
              window.setTimeout(() => {
                if (this.currentJob?.requestId === requestId) this.finalizeCurrentJob();
              }, 150);
            }
          }, movetime + 1800),
        };

        this.currentJob = job;
        if (this.lastMultiPv !== multiPv) {
          this.worker!.postMessage(`setoption name MultiPV value ${multiPv}`);
          this.lastMultiPv = multiPv;
        }
        this.worker!.postMessage(`position fen ${fen}`);
        this.worker!.postMessage(`go depth ${depth} movetime ${movetime}`);
      });
    }

    // Server fallback if browser WebWorker Stockfish is unavailable
    if (aiProToken) {
      const accessToken = await getAccessToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-AI-Pro-Token': aiProToken,
      };
      if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
      }
      const res = await fetch('/api/ai-pro/analyze', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          fen,
          level: settings.level,
          multiPv,
          customDepth: depth,
          customTimeMs: movetime,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as EngineAnalysisResult;
        return { ...data, requestId };
      }
    }

    throw new Error('Stockfish NNUE engine could not initialize.');
  }

  async analyzeOpponentThreats(
    fen: string,
    aiProToken?: string | null
  ): Promise<OpponentThreatReport> {
    const valid = validateFenStrict(fen);
    if (!valid.valid) {
      return {
        sideInThreat: 'w',
        inCheck: false,
        checksAvailable: [],
        capturesAvailable: [],
        hangingPieces: [],
        opponentBestReplies: [],
      };
    }

    const chess = new Chess(fen);
    const sideInThreat = chess.turn() as PieceColor;
    const inCheck = chess.inCheck();

    // Legal checks & captures for the side to move or opponent
    const legalVerbose = chess.moves({ verbose: true });
    const checksAvailable = legalVerbose.filter((m) => m.san.includes('+')).map((m) => m.san).slice(0, 8);
    const capturesAvailable = legalVerbose.filter((m) => Boolean(m.captured)).map((m) => m.san).slice(0, 8);

    const patterns = detectTacticalPatterns(fen);
    const PIECE_VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
    const hangingPieces: OpponentThreatReport['hangingPieces'] = [];
    for (const p of patterns) {
      if (p.type === 'hanging_piece' && p.squares[0]) {
        const sq = p.squares[0] as Square;
        const piece = chess.get(sq);
        if (piece) {
          hangingPieces.push({
            square: sq,
            piece: `${piece.color === 'w' ? 'White' : 'Black'} ${piece.type.toUpperCase()}`,
            value: PIECE_VALUES[piece.type] || 1,
          });
        }
      }
    }

    // Evaluate top candidate moves and see what opponent replies immediately!
    const quickSettings: AiProSettings = {
      ...DEFAULT_AI_PRO_SETTINGS,
      level: 1,
      multiPv: 3,
      customDepth: 10,
      customTimeMs: 420,
    };
    const branches: OpponentReplyBranch[] = [];
    try {
      const rootAnalysis = await this.analyze({
        fen,
        settings: quickSettings,
        aiProToken,
      });

      for (const cand of rootAnalysis.candidates.slice(0, 3)) {
        const sim = new Chess(fen);
        try {
          sim.move({ from: cand.from, to: cand.to, promotion: cand.promotion });
          const oppUci = cand.pvUci[1];
          const oppSan = cand.pvSan[1];
          const counterSan = cand.pvSan[2];
          const counterUci = cand.pvUci[2];

          let oppFrom = '';
          let oppTo = '';
          if (oppUci && oppUci.length >= 4) {
            oppFrom = oppUci.slice(0, 2);
            oppTo = oppUci.slice(2, 4);
          }

          const threatSummary = oppSan
            ? `If ${cand.san}, opponent answers ${oppSan}${oppSan.includes('+') ? ' (check)' : oppSan.includes('x') ? ' (capture)' : ''}`
            : `After ${cand.san}, position leads to ${cand.pvSan.slice(0, 3).join(' ')}`;

          branches.push({
            moveSan: oppSan || cand.san,
            moveUci: oppUci || cand.uci,
            from: oppFrom || cand.from,
            to: oppTo || cand.to,
            resultingFen: sim.fen(),
            evalCpForSideToMove: cand.cp,
            mate: cand.mate,
            threatSummary,
            bestCounterSan: counterSan,
            bestCounterUci: counterUci,
            counterContinuationSan: cand.pvSan.slice(0, 5),
          });
        } catch {
          // Skip invalid continuation
        }
      }
    } catch {
      // Non-fatal
    }

    return {
      sideInThreat,
      inCheck,
      checksAvailable,
      capturesAvailable,
      hangingPieces,
      opponentBestReplies: branches,
    };
  }

  async fetchTablebase(fen: string, aiProToken: string | null) {
    if (!aiProToken) {
      return { available: false, note: 'Unlocked AI PRO session required.' };
    }
    const accessToken = await getAccessToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-AI-Pro-Token': aiProToken,
    };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }
    const res = await fetch('/api/ai-pro/tablebase', {
      method: 'POST',
      headers,
      body: JSON.stringify({ fen }),
    });
    if (!res.ok) {
      return { available: false, note: 'Tablebase lookup failed.' };
    }
    return (await res.json()) as {
      available: boolean;
      category?: string;
      wdl?: number;
      dtm?: number | null;
      dtz?: number | null;
      bestMoveSan?: string;
      bestMoveUci?: string;
      note?: string;
    };
  }

  async fetchExplanation(params: {
    fen: string;
    candidate: MultiPvCandidate;
    lang: 'en' | 'id';
    mode: 'quick' | 'gm';
    aiProToken: string | null;
  }): Promise<{ explanation: string; source: string }> {
    const { fen, candidate, lang, mode, aiProToken } = params;
    const tactics = detectTacticalPatterns(fen);
    const metrics = analyzePositionalMetrics(fen, new Chess(fen).turn() as PieceColor);
    const fallback = buildVerifiedExplanation({ candidate, tactics, metrics, lang, mode });

    if (!aiProToken) {
      return { explanation: fallback, source: 'engine_verified' };
    }
    try {
      const accessToken = await getAccessToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-AI-Pro-Token': aiProToken,
      };
      if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
      }
      const res = await fetch('/api/ai-pro/explain', {
        method: 'POST',
        headers,
        body: JSON.stringify({ fen, candidate, lang, mode }),
      });
      if (!res.ok) return { explanation: fallback, source: 'engine_verified' };
      return (await res.json()) as { explanation: string; source: string };
    } catch {
      return { explanation: fallback, source: 'engine_verified' };
    }
  }
}

export const stockfishService = new StockfishService();
