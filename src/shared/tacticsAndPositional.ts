import { Chess, type Square } from 'chess.js';
import { VERIFIED_OPENINGS } from './catalog';
import type {
  EndgameAnalysis,
  MoveQualityClass,
  MultiPvCandidate,
  OpeningInfo,
  PieceColor,
  PositionalMetrics,
  TacticPattern,
} from './chessTypes';

const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3.1,
  r: 5,
  q: 9,
  k: 0,
};

const PIECE_INT_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const CENTER_SQUARES: Square[] = ['d4', 'e4', 'd5', 'e5'];
const EXTENDED_CENTER: Square[] = ['c3', 'd3', 'e3', 'f3', 'c4', 'f4', 'c5', 'f5', 'c6', 'd6', 'e6', 'f6'];

export function cpToWinProbability(cp: number, mate: number | null): number {
  if (mate !== null) {
    return mate > 0 ? 99.5 : 0.5;
  }
  const winProb = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
  return Math.max(0.5, Math.min(99.5, Math.round(winProb * 10) / 10));
}

export function classifyMultiPvMove(
  candidate: { cp: number; mate: number | null; multipv: number },
  bestCp: number,
  bestMate: number | null
): MoveQualityClass {
  if (candidate.multipv === 1) {
    return 'best';
  }
  if (bestMate !== null && bestMate > 0) {
    if (candidate.mate !== null && candidate.mate > 0) return 'excellent';
    if (candidate.cp >= 300) return 'safe_defensive';
    return 'risky';
  }
  if (candidate.mate !== null && candidate.mate < 0) {
    return 'losing';
  }
  const drop = bestCp - candidate.cp;
  if (drop <= 35) return 'excellent';
  if (drop <= 110) return 'safe_defensive';
  if (drop <= 240) return 'risky';
  return 'losing';
}

export function validateFenStrict(fen: string): { valid: boolean; error?: string } {
  if (!fen || typeof fen !== 'string' || fen.length > 160) {
    return { valid: false, error: 'FEN must be a valid string under 160 characters.' };
  }
  try {
    const chess = new Chess(fen.trim());
    // Ensure both kings exist exactly once
    const board = chess.board();
    let whiteKings = 0;
    let blackKings = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const sq = board[r][c];
        if (sq?.type === 'k') {
          if (sq.color === 'w') whiteKings++;
          else blackKings++;
        }
      }
    }
    if (whiteKings !== 1 || blackKings !== 1) {
      return { valid: false, error: 'Invalid king count on board.' };
    }
    return { valid: true };
  } catch (err) {
    return { valid: false, error: err instanceof Error ? err.message : 'Invalid FEN.' };
  }
}

export function uciLineToSan(fen: string, uciMoves: string[]): string[] {
  const check = validateFenStrict(fen);
  if (!check.valid) return [];
  const chess = new Chess(fen);
  const result: string[] = [];
  for (const uci of uciMoves) {
    if (!uci || uci.length < 4) break;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length >= 5 ? (uci[4].toLowerCase() as 'q' | 'r' | 'b' | 'n') : undefined;
    try {
      const m = chess.move({ from, to, promotion });
      if (!m) break;
      result.push(m.san);
    } catch {
      break;
    }
  }
  return result;
}

export function detectForcedMateInMoves(fen: string, maxPlies = 3): {
  found: boolean;
  mateIn: number | null;
  pvSan: string[];
  pvUci: string[];
} {
  // Fast deterministic tactical fallback helper up to mate-in-2 (or used in unit tests alongside Stockfish)
  const check = validateFenStrict(fen);
  if (!check.valid) return { found: false, mateIn: null, pvSan: [], pvUci: [] };

  const root = new Chess(fen);
  if (root.isCheckmate()) {
    return { found: false, mateIn: null, pvSan: [], pvUci: [] };
  }

  // Mate in 1
  const m1 = root.moves({ verbose: true });
  for (const mv of m1) {
    root.move(mv);
    if (root.isCheckmate()) {
      const uci = `${mv.from}${mv.to}${mv.promotion || ''}`;
      root.undo();
      return { found: true, mateIn: 1, pvSan: [mv.san], pvUci: [uci] };
    }
    root.undo();
  }

  if (maxPlies < 3) {
    return { found: false, mateIn: null, pvSan: [], pvUci: [] };
  }

  // Mate in 2 (for attacker move -> all defender replies -> attacker mates)
  for (const mv1 of m1) {
    root.move(mv1);
    const replies = root.moves({ verbose: true });
    if (replies.length === 0) {
      root.undo();
      continue; // stalemate, not mate
    }
    let allRepliesMated = true;
    let sampleReplySan = '';
    let sampleReplyUci = '';
    let sampleMateSan = '';
    let sampleMateUci = '';

    for (const rep of replies) {
      root.move(rep);
      const m2Moves = root.moves({ verbose: true });
      let foundMateForReply = false;
      for (const mv2 of m2Moves) {
        root.move(mv2);
        if (root.isCheckmate()) {
          foundMateForReply = true;
          if (!sampleReplySan) {
            sampleReplySan = rep.san;
            sampleReplyUci = `${rep.from}${rep.to}${rep.promotion || ''}`;
            sampleMateSan = mv2.san;
            sampleMateUci = `${mv2.from}${mv2.to}${mv2.promotion || ''}`;
          }
          root.undo();
          break;
        }
        root.undo();
      }
      root.undo();
      if (!foundMateForReply) {
        allRepliesMated = false;
        break;
      }
    }
    root.undo();
    if (allRepliesMated && sampleMateSan) {
      return {
        found: true,
        mateIn: 2,
        pvSan: [mv1.san, sampleReplySan, sampleMateSan],
        pvUci: [`${mv1.from}${mv1.to}${mv1.promotion || ''}`, sampleReplyUci, sampleMateUci],
      };
    }
  }

  return { found: false, mateIn: null, pvSan: [], pvUci: [] };
}

function getAllSquares(): Square[] {
  const out: Square[] = [];
  for (let f = 0; f < 8; f++) {
    for (let r = 1; r <= 8; r++) {
      out.push(`${String.fromCharCode(97 + f)}${r}` as Square);
    }
  }
  return out;
}

const ALL_SQUARES = getAllSquares();

function getSquareCoords(sq: string): { f: number; r: number } {
  return { f: sq.charCodeAt(0) - 97, r: Number(sq[1]) - 1 };
}

function toSquare(f: number, r: number): Square | null {
  if (f < 0 || f > 7 || r < 0 || r > 7) return null;
  return `${String.fromCharCode(97 + f)}${r + 1}` as Square;
}

function getPieceAttacks(chess: Chess, sq: Square, type: string, color: PieceColor): Square[] {
  const { f, r } = getSquareCoords(sq);
  const attacked: Square[] = [];

  if (type === 'p') {
    const dir = color === 'w' ? 1 : -1;
    for (const df of [-1, 1]) {
      const target = toSquare(f + df, r + dir);
      if (target) attacked.push(target);
    }
    return attacked;
  }

  if (type === 'n') {
    const jumps = [
      [1, 2], [2, 1], [-1, 2], [-2, 1],
      [1, -2], [2, -1], [-1, -2], [-2, -1],
    ];
    for (const [df, dr] of jumps) {
      const t = toSquare(f + df, r + dr);
      if (t) attacked.push(t);
    }
    return attacked;
  }

  if (type === 'k') {
    for (let df = -1; df <= 1; df++) {
      for (let dr = -1; dr <= 1; dr++) {
        if (df === 0 && dr === 0) continue;
        const t = toSquare(f + df, r + dr);
        if (t) attacked.push(t);
      }
    }
    return attacked;
  }

  const dirs: Array<[number, number]> = [];
  if (type === 'b' || type === 'q') {
    dirs.push([1, 1], [1, -1], [-1, 1], [-1, -1]);
  }
  if (type === 'r' || type === 'q') {
    dirs.push([1, 0], [-1, 0], [0, 1], [0, -1]);
  }

  for (const [df, dr] of dirs) {
    let cf = f + df;
    let cr = r + dr;
    while (cf >= 0 && cf < 8 && cr >= 0 && cr < 8) {
      const target = toSquare(cf, cr)!;
      attacked.push(target);
      if (chess.get(target)) break;
      cf += df;
      cr += dr;
    }
  }

  return attacked;
}

export function detectTacticalPatterns(fen: string): TacticPattern[] {
  const valid = validateFenStrict(fen);
  if (!valid.valid) return [];
  const chess = new Chess(fen);
  const patterns: TacticPattern[] = [];
  const board = chess.board();

  // Build attack maps
  const attackedBy: Record<PieceColor, Map<Square, Array<{ square: Square; type: string }>>> = {
    w: new Map(),
    b: new Map(),
  };

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece) continue;
      const sq = toSquare(c, 7 - r)!;
      const targets = getPieceAttacks(chess, sq, piece.type, piece.color);
      for (const t of targets) {
        const list = attackedBy[piece.color].get(t) || [];
        list.push({ square: sq, type: piece.type });
        attackedBy[piece.color].set(t, list);
      }
    }
  }

  // 1. Hanging pieces & Forks
  for (const sq of ALL_SQUARES) {
    const piece = chess.get(sq);
    if (!piece) continue;
    const opp: PieceColor = piece.color === 'w' ? 'b' : 'w';
    const attackers = attackedBy[opp].get(sq) || [];
    const defenders = attackedBy[piece.color].get(sq) || [];

    if (piece.type !== 'k' && attackers.length > 0 && defenders.length === 0) {
      patterns.push({
        id: `hang_${sq}`,
        type: 'hanging_piece',
        label: `Undefended ${piece.type.toUpperCase()} on ${sq}`,
        labelId: `Perwira tak terjaga (${piece.type.toUpperCase()}) di ${sq}`,
        severity: PIECE_INT_VALUES[piece.type] >= 5 ? 'critical' : 'high',
        attackerColor: opp,
        squares: [sq, attackers[0].square],
        description: `${opp === 'w' ? 'White' : 'Black'} attacks an undefended piece on ${sq}.`,
        descriptionId: `${opp === 'w' ? 'Putih' : 'Hitam'} mengancam perwira tanpa pelindung di ${sq}.`,
      });
    }

    // Fork check: piece attacks >=2 higher-value or undefended enemy pieces (including K)
    const attacks = getPieceAttacks(chess, sq, piece.type, piece.color);
    const highValueTargets: Square[] = [];
    for (const t of attacks) {
      const tp = chess.get(t);
      if (tp && tp.color !== piece.color) {
        const tpVal = tp.type === 'k' ? 10 : PIECE_INT_VALUES[tp.type];
        const myVal = PIECE_INT_VALUES[piece.type];
        const isUndef = (attackedBy[tp.color].get(t) || []).length === 0;
        if (tpVal > myVal || tp.type === 'k' || isUndef) {
          highValueTargets.push(t);
        }
      }
    }
    if (highValueTargets.length >= 2) {
      patterns.push({
        id: `fork_${sq}`,
        type: 'fork',
        label: `Active Fork from ${sq}`,
        labelId: `Ancaman Garpu (Fork) dari ${sq}`,
        severity: 'critical',
        attackerColor: piece.color,
        squares: [sq, ...highValueTargets],
        description: `Piece on ${sq} simultaneously targets ${highValueTargets.join(' & ')}.`,
        descriptionId: `Perwira di ${sq} menyerang ${highValueTargets.join(' & ')} sekaligus.`,
      });
    }
  }

  // 2. Pins & Skewers along rays
  for (const sq of ALL_SQUARES) {
    const slider = chess.get(sq);
    if (!slider || (slider.type !== 'b' && slider.type !== 'r' && slider.type !== 'q')) continue;
    const dirs: Array<[number, number]> = [];
    if (slider.type === 'b' || slider.type === 'q') dirs.push([1, 1], [1, -1], [-1, 1], [-1, -1]);
    if (slider.type === 'r' || slider.type === 'q') dirs.push([1, 0], [-1, 0], [0, 1], [0, -1]);

    const { f, r } = getSquareCoords(sq);
    for (const [df, dr] of dirs) {
      let cf = f + df;
      let cr = r + dr;
      let first: { sq: Square; type: string; color: PieceColor } | null = null;
      let second: { sq: Square; type: string; color: PieceColor } | null = null;

      while (cf >= 0 && cf < 8 && cr >= 0 && cr < 8) {
        const curSq = toSquare(cf, cr)!;
        const p = chess.get(curSq);
        if (p) {
          if (!first) first = { sq: curSq, type: p.type, color: p.color };
          else {
            second = { sq: curSq, type: p.type, color: p.color };
            break;
          }
        }
        cf += df;
        cr += dr;
      }

      if (first && second && first.color !== slider.color && second.color !== slider.color) {
        const v1 = first.type === 'k' ? 10 : PIECE_INT_VALUES[first.type];
        const v2 = second.type === 'k' ? 10 : PIECE_INT_VALUES[second.type];
        if (second.type === 'k' || v2 > v1) {
          patterns.push({
            id: `pin_${sq}_${first.sq}`,
            type: 'pin',
            label: `${second.type === 'k' ? 'Absolute' : 'Relative'} Pin (${first.sq} → ${second.sq})`,
            labelId: `Paku ${second.type === 'k' ? 'Mutlak' : 'Relatif'} (${first.sq} → ${second.sq})`,
            severity: 'high',
            attackerColor: slider.color,
            squares: [sq, first.sq, second.sq],
            description: `${slider.type.toUpperCase()} on ${sq} pins ${first.sq} against ${second.sq}.`,
            descriptionId: `${slider.type.toUpperCase()} di ${sq} memaku ${first.sq} di depan ${second.sq}.`,
          });
        } else if (first.type === 'k' || v1 > v2) {
          patterns.push({
            id: `skewer_${sq}_${first.sq}`,
            type: 'skewer',
            label: `Skewer (${first.sq} → ${second.sq})`,
            labelId: `Tusukan Sate / Skewer (${first.sq} → ${second.sq})`,
            severity: 'high',
            attackerColor: slider.color,
            squares: [sq, first.sq, second.sq],
            description: `Front piece on ${first.sq} is skewered in front of ${second.sq}.`,
            descriptionId: `Perwira bernilai tinggi di ${first.sq} tertusuk di depan ${second.sq}.`,
          });
        }
      }

      // Battery detection (two friendly sliders aligned)
      if (first && second && first.color === slider.color && first.type !== 'k' && (first.type === 'q' || first.type === 'r' || first.type === 'b')) {
        if ((slider.type === 'r' && (first.type === 'q' || first.type === 'r') && (df === 0 || dr === 0)) ||
            (slider.type === 'b' && (first.type === 'q' || first.type === 'b') && df !== 0 && dr !== 0)) {
          patterns.push({
            id: `battery_${sq}_${first.sq}`,
            type: 'battery',
            label: `Line Battery (${sq} + ${first.sq})`,
            labelId: `Baterai Serangan (${sq} + ${first.sq})`,
            severity: 'info',
            attackerColor: slider.color,
            squares: [sq, first.sq],
            description: `Aligned heavy/diagonal battery boosting pressure along the ray.`,
            descriptionId: `Dua perwira sejajar menggandakan tekanan di garis serang.`,
          });
        }
      }
    }
  }

  // 3. Double check, checks, passed pawns, back-rank & promotion threats
  if (chess.inCheck()) {
    const turn = chess.turn() as PieceColor;
    const opp: PieceColor = turn === 'w' ? 'b' : 'w';
    const kingSq = ALL_SQUARES.find((s) => {
      const p = chess.get(s);
      return p?.type === 'k' && p.color === turn;
    });
    if (kingSq) {
      const checkers = attackedBy[opp].get(kingSq) || [];
      if (checkers.length >= 2) {
        patterns.push({
          id: `double_check_${kingSq}`,
          type: 'double_check',
          label: `Double Check on ${kingSq}!`,
          labelId: `Skak Ganda ke ${kingSq}!`,
          severity: 'critical',
          attackerColor: opp,
          squares: [kingSq, ...checkers.map((c) => c.square)],
          description: `Two pieces check the king simultaneously; only a king move is legal.`,
          descriptionId: `Dua perwira memberi skak bersamaan; hanya raja yang bisa bergerak.`,
        });
      }
    }
  }

  // Back-rank vulnerability check
  for (const color of ['w', 'b'] as PieceColor[]) {
    const backRank = color === 'w' ? '1' : '8';
    const shieldRank = color === 'w' ? '2' : '7';
    const kingSq = ALL_SQUARES.find((s) => {
      const p = chess.get(s);
      return p?.type === 'k' && p.color === color && s[1] === backRank;
    });
    if (kingSq) {
      const kf = kingSq.charCodeAt(0) - 97;
      let trapped = true;
      for (const df of [-1, 0, 1]) {
        const escape = toSquare(kf + df, Number(shieldRank) - 1);
        if (escape) {
          const p = chess.get(escape);
          if (!p || p.color !== color) {
            trapped = false;
            break;
          }
        }
      }
      if (trapped) {
        patterns.push({
          id: `back_rank_${color}`,
          type: 'back_rank',
          label: `${color === 'w' ? 'White' : 'Black'} Back-Rank Weakness`,
          labelId: `Kelemahan Baris Belakang (${color === 'w' ? 'Putih' : 'Hitam'})`,
          severity: 'medium',
          attackerColor: color === 'w' ? 'b' : 'w',
          squares: [kingSq],
          description: `King on ${kingSq} has no luft escape square on rank ${shieldRank}.`,
          descriptionId: `Raja di ${kingSq} tidak memiliki petak napas (luft) di baris ${shieldRank}.`,
        });
      }
    }
  }

  // Passed pawn / promotion threat
  for (const sq of ALL_SQUARES) {
    const p = chess.get(sq);
    if (!p || p.type !== 'p') continue;
    const rankNum = Number(sq[1]);
    if ((p.color === 'w' && rankNum === 7) || (p.color === 'b' && rankNum === 2)) {
      patterns.push({
        id: `promo_${sq}`,
        type: 'promotion_threat',
        label: `Promotion Threat on ${sq}`,
        labelId: `Ancaman Promosi Pion di ${sq}`,
        severity: 'critical',
        attackerColor: p.color,
        squares: [sq],
        description: `Pawn on ${sq} is one step away from queening.`,
        descriptionId: `Pion di ${sq} tinggal satu langkah menuju promosi.`,
      });
    }
  }

  // Deduplicate by id
  const unique = new Map<string, TacticPattern>();
  for (const pat of patterns) {
    if (!unique.has(pat.id)) unique.set(pat.id, pat);
  }
  return Array.from(unique.values()).slice(0, 16);
}

export function analyzePositionalMetrics(fen: string, viewerColor: PieceColor = 'w'): PositionalMetrics {
  const valid = validateFenStrict(fen);
  if (!valid.valid) {
    return {
      heuristic: true,
      materialWhite: 0,
      materialBlack: 0,
      materialBalance: 0,
      mobilityWhite: 0,
      mobilityBlack: 0,
      centerControlWhite: 0,
      centerControlBlack: 0,
      kingSafetyWhite: 50,
      kingSafetyBlack: 50,
      pawnStructureScore: 0,
      isolatedPawns: [],
      doubledPawns: [],
      passedPawns: [],
      spaceControlWhite: 0,
      spaceControlBlack: 0,
      phase: 'opening',
      summary: 'Invalid FEN position.',
      summaryId: 'Posisi FEN tidak valid.',
    };
  }

  const chess = new Chess(fen);
  let matW = 0;
  let matB = 0;
  let nonKingCount = 0;
  const whitePawnFiles = new Map<number, number[]>();
  const blackPawnFiles = new Map<number, number[]>();
  let whiteKingSq: Square | null = null;
  let blackKingSq: Square | null = null;
  let centerW = 0;
  let centerB = 0;
  let spaceW = 0;
  let spaceB = 0;

  for (const sq of ALL_SQUARES) {
    const p = chess.get(sq);
    if (!p) continue;
    const { f, r } = getSquareCoords(sq);
    if (p.type !== 'k') {
      nonKingCount++;
      const v = PIECE_VALUES[p.type] || 0;
      if (p.color === 'w') matW += v;
      else matB += v;
    } else {
      if (p.color === 'w') whiteKingSq = sq;
      else blackKingSq = sq;
    }

    if (p.type === 'p') {
      const map = p.color === 'w' ? whitePawnFiles : blackPawnFiles;
      const arr = map.get(f) || [];
      arr.push(r);
      map.set(f, arr);
    }

    const attacks = getPieceAttacks(chess, sq, p.type, p.color);
    for (const att of attacks) {
      if (CENTER_SQUARES.includes(att)) {
        if (p.color === 'w') centerW += 2;
        else centerB += 2;
      } else if (EXTENDED_CENTER.includes(att)) {
        if (p.color === 'w') centerW += 1;
        else centerB += 1;
      }
      const ar = Number(att[1]);
      if (p.color === 'w' && ar >= 5) spaceW++;
      if (p.color === 'b' && ar <= 4) spaceB++;
    }
  }

  // Mobility
  const currentTurn = chess.turn();
  const currentMobility = chess.moves().length;
  let whiteMob = currentMobility;
  let blackMob = currentMobility;
  try {
    const parts = fen.split(' ');
    parts[1] = currentTurn === 'w' ? 'b' : 'w';
    parts[3] = '-';
    const flipped = new Chess(parts.join(' '));
    const oppMob = flipped.moves().length;
    if (currentTurn === 'w') blackMob = oppMob;
    else whiteMob = oppMob;
  } catch {
    // Fallback when king of non-side-to-move is in check
  }

  // Pawn structure (isolated, doubled, passed)
  const isolatedPawns: string[] = [];
  const doubledPawns: string[] = [];
  const passedPawns: string[] = [];
  let structScore = 0;

  for (const [f, ranks] of whitePawnFiles.entries()) {
    if (ranks.length > 1) {
      structScore -= 12 * (ranks.length - 1);
      for (const r of ranks) doubledPawns.push(toSquare(f, r)!);
    }
    if (!whitePawnFiles.has(f - 1) && !whitePawnFiles.has(f + 1)) {
      structScore -= 10 * ranks.length;
      for (const r of ranks) isolatedPawns.push(toSquare(f, r)!);
    }
    for (const r of ranks) {
      const blockers = [f - 1, f, f + 1].some((bf) =>
        (blackPawnFiles.get(bf) || []).some((br) => br > r)
      );
      if (!blockers) {
        structScore += 18;
        passedPawns.push(toSquare(f, r)!);
      }
    }
  }

  for (const [f, ranks] of blackPawnFiles.entries()) {
    if (ranks.length > 1) {
      structScore += 12 * (ranks.length - 1);
      for (const r of ranks) doubledPawns.push(toSquare(f, r)!);
    }
    if (!blackPawnFiles.has(f - 1) && !blackPawnFiles.has(f + 1)) {
      structScore += 10 * ranks.length;
      for (const r of ranks) isolatedPawns.push(toSquare(f, r)!);
    }
    for (const r of ranks) {
      const blockers = [f - 1, f, f + 1].some((bf) =>
        (whitePawnFiles.get(bf) || []).some((wr) => wr < r)
      );
      if (!blockers) {
        structScore -= 18;
        passedPawns.push(toSquare(f, r)!);
      }
    }
  }

  const calcKingSafety = (ksq: Square | null, color: PieceColor): number => {
    if (!ksq) return 50;
    const { f, r } = getSquareCoords(ksq);
    let score = 62;
    const shieldRank = color === 'w' ? r + 1 : r - 1;
    if (shieldRank >= 0 && shieldRank < 8) {
      for (const df of [-1, 0, 1]) {
        const s = toSquare(f + df, shieldRank);
        const p = s ? chess.get(s) : null;
        if (p && p.type === 'p' && p.color === color) score += 10;
      }
    }
    if (f === 3 || f === 4) score -= 18; // center king penalty in middlegame
    return Math.max(15, Math.min(100, score));
  };

  const kingSafetyWhite = calcKingSafety(whiteKingSq, 'w');
  const kingSafetyBlack = calcKingSafety(blackKingSq, 'b');

  const phase: PositionalMetrics['phase'] =
    nonKingCount <= 10 || matW + matB <= 22
      ? 'endgame'
      : nonKingCount >= 24
        ? 'opening'
        : 'middlegame';

  const balance = Math.round((matW - matB) * 10) / 10;
  const viewerAdv = viewerColor === 'w' ? balance : -balance;

  const summary =
    phase === 'endgame'
      ? `Endgame heuristic: ${viewerAdv > 0 ? 'material advantage' : viewerAdv < 0 ? 'material deficit' : 'balanced material'}, ${passedPawns.length} passed pawn(s).`
      : `${phase[0].toUpperCase() + phase.slice(1)} heuristic: Center control W:${centerW} vs B:${centerB}, King safety W:${kingSafetyWhite}% vs B:${kingSafetyBlack}%.`;

  const summaryId =
    phase === 'endgame'
      ? `Heuristik akhir permainan: ${viewerAdv > 0 ? 'unggul materi' : viewerAdv < 0 ? 'tertinggal materi' : 'materi seimbang'}, ${passedPawns.length} pion bebas.`
      : `Heuristik ${phase === 'opening' ? 'pembukaan' : 'permainan tengah'}: Kontrol pusat P:${centerW} vs H:${centerB}, Keamanan raja P:${kingSafetyWhite}% vs H:${kingSafetyBlack}%.`;

  return {
    heuristic: true,
    materialWhite: Math.round(matW * 10) / 10,
    materialBlack: Math.round(matB * 10) / 10,
    materialBalance: balance,
    mobilityWhite: whiteMob,
    mobilityBlack: blackMob,
    centerControlWhite: centerW,
    centerControlBlack: centerB,
    kingSafetyWhite,
    kingSafetyBlack,
    pawnStructureScore: Math.max(-100, Math.min(100, structScore)),
    isolatedPawns,
    doubledPawns,
    passedPawns,
    spaceControlWhite: spaceW,
    spaceControlBlack: spaceB,
    phase,
    summary,
    summaryId,
  };
}

export function identifyOpening(sanMoves: string[]): OpeningInfo | null {
  if (!sanMoves || sanMoves.length === 0) return null;
  let bestMatch: (typeof VERIFIED_OPENINGS)[number] | null = null;
  let bestLen = 0;
  for (const op of VERIFIED_OPENINGS) {
    if (sanMoves.length >= op.moves.length) {
      const matches = op.moves.every((m, idx) => sanMoves[idx] === m);
      if (matches && op.moves.length > bestLen) {
        bestLen = op.moves.length;
        bestMatch = op;
      }
    }
  }
  if (!bestMatch) return null;
  return {
    eco: bestMatch.eco,
    name: bestMatch.name,
    nameId: bestMatch.nameId,
    moves: [...bestMatch.moves],
    plan: bestMatch.plan,
    planId: bestMatch.planId,
    keyIdeas: [...bestMatch.keyIdeas],
    commonTraps: [...bestMatch.commonTraps],
  };
}

export function analyzeEndgamePosition(fen: string): EndgameAnalysis {
  const valid = validateFenStrict(fen);
  if (!valid.valid) {
    return {
      isEndgame: false,
      pieceCount: 32,
      category: 'Invalid FEN',
      categoryId: 'FEN Tidak Valid',
      hasOpposition: null,
      tablebaseEligible: false,
      guidance: 'Provide a legal FEN position.',
      guidanceId: 'Masukkan posisi FEN yang sah.',
    };
  }

  const chess = new Chess(fen);
  const counts: Record<string, number> = { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 };
  let totalPieces = 0;
  let wk: { f: number; r: number } | null = null;
  let bk: { f: number; r: number } | null = null;

  for (const sq of ALL_SQUARES) {
    const p = chess.get(sq);
    if (!p) continue;
    totalPieces++;
    counts[p.type]++;
    if (p.type === 'k') {
      const coords = getSquareCoords(sq);
      if (p.color === 'w') wk = coords;
      else bk = coords;
    }
  }

  const nonKingMaterial = counts.q * 9 + counts.r * 5 + counts.b * 3 + counts.n * 3 + counts.p;
  const isEndgame = totalPieces <= 12 || (counts.q === 0 && nonKingMaterial <= 22);
  const tablebaseEligible = totalPieces <= 7;

  let category = 'Middlegame / Transition';
  let categoryId = 'Transisi Permainan Tengah';
  let guidance = 'Consolidate king safety and coordinate minor/major pieces before simplifying.';
  let guidanceId = 'Perkuat keamanan raja dan koordinasikan perwira sebelum menyederhanakan posisi.';

  if (counts.q + counts.r + counts.b + counts.n === 0 && counts.p > 0) {
    category = 'King & Pawn Endgame';
    categoryId = 'Akhir Permainan Raja & Pion';
    guidance = 'King activity and opposition decide victory; escort passed pawns to promotion squares.';
    guidanceId = 'Keaktifan raja dan oposisi menentukan kemenangan; kawal pion bebas hingga promosi.';
  } else if (counts.r > 0 && counts.q === 0 && counts.b === 0 && counts.n === 0) {
    category = 'Rook Endgame';
    categoryId = 'Akhir Permainan Benteng';
    guidance = 'Place rooks behind passed pawns (Tarrasch rule) and activate your king toward the center.';
    guidanceId = 'Tempatkan benteng di belakang pion bebas dan aktifkan raja menuju pusat papan.';
  } else if (counts.q > 0 && counts.r === 0 && totalPieces <= 8) {
    category = 'Queen Endgame';
    categoryId = 'Akhir Permainan Menteri';
    guidance = 'Guard against perpetual check and centralize your queen to control long diagonals.';
    guidanceId = 'Waspadai skak abadi dan posisikan menteri di pusat untuk menguasai diagonal.';
  } else if (isEndgame) {
    category = 'Minor / Mixed Endgame';
    categoryId = 'Akhir Permainan Perwira Ringan';
    guidance = 'Avoid fixing pawns on the same color as your bishop; activate your king immediately.';
    guidanceId = 'Hindari menempatkan pion pada warna petak gajah sendiri dan aktifkan raja.';
  }

  let hasOpposition: boolean | null = null;
  if (wk && bk && counts.q + counts.r + counts.b + counts.n === 0) {
    const df = Math.abs(wk.f - bk.f);
    const dr = Math.abs(wk.r - bk.r);
    hasOpposition = (df === 0 && dr === 2) || (dr === 0 && df === 2) || (df === 2 && dr === 2);
  }

  return {
    isEndgame,
    pieceCount: totalPieces,
    category,
    categoryId,
    hasOpposition,
    tablebaseEligible,
    guidance,
    guidanceId,
  };
}

export function buildVerifiedExplanation(params: {
  candidate: MultiPvCandidate;
  tactics: TacticPattern[];
  metrics: PositionalMetrics;
  lang: 'en' | 'id';
  mode: 'quick' | 'gm';
}): string {
  const { candidate, tactics, metrics, lang, mode } = params;
  const evalText =
    candidate.mate !== null
      ? candidate.mate > 0
        ? lang === 'id'
          ? `Skakmat paksa dalam ${candidate.mate} langkah`
          : `Forced mate in ${candidate.mate}`
        : lang === 'id'
          ? `Terancam skakmat dalam ${Math.abs(candidate.mate)}`
          : `Faces mate in ${Math.abs(candidate.mate)}`
      : `${candidate.cp >= 0 ? '+' : ''}${(candidate.cp / 100).toFixed(2)}`;

  if (mode === 'quick') {
    if (lang === 'id') {
      return `${candidate.san} (${evalText}, peluang menang ${candidate.winProbability}%): memperkuat posisi di fase ${
        metrics.phase === 'opening' ? 'pembukaan' : metrics.phase === 'middlegame' ? 'permainan tengah' : 'akhir permainan'
      }${candidate.pvSan.length > 1 ? ` dengan lanjutan ${candidate.pvSan.slice(0, 3).join(' → ')}` : ''}.`;
    }
    return `${candidate.san} (${evalText}, ${candidate.winProbability}% win probability): improves position in the ${metrics.phase}${
      candidate.pvSan.length > 1 ? ` following ${candidate.pvSan.slice(0, 3).join(' → ')}` : ''
    }.`;
  }

  const activeTactic = tactics[0];
  if (lang === 'id') {
    const tacNote = activeTactic ? ` Motif terdeteksi: ${activeTactic.labelId}.` : '';
    return `Rekomendasi Stockfish NNUE ${candidate.san} (Kedalaman ${candidate.depth}, Evaluasi ${evalText}): Rangkaian utama ${candidate.pvSan.slice(0, 5).join(' ')}.${tacNote} ${metrics.summaryId}`;
  }
  const tacNote = activeTactic ? ` Detected pattern: ${activeTactic.label}.` : '';
  return `Stockfish NNUE top line ${candidate.san} (Depth ${candidate.depth}, Eval ${evalText}): Principal variation ${candidate.pvSan.slice(0, 5).join(' ')}.${tacNote} ${metrics.summary}`;
}
