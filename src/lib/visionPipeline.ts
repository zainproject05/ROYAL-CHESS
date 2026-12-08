import { Chess } from 'chess.js';
import type { PieceColor } from '../shared/chessTypes';
import { validateFenStrict } from '../shared/tacticsAndPositional';

export type VisionPieceCode =
  | 'empty'
  | 'wP'
  | 'wN'
  | 'wB'
  | 'wR'
  | 'wQ'
  | 'wK'
  | 'bP'
  | 'bN'
  | 'bB'
  | 'bR'
  | 'bQ'
  | 'bK';

export interface NormalizedCorner {
  x: number; // 0..1
  y: number; // 0..1
}

export const DEFAULT_CORNERS: [NormalizedCorner, NormalizedCorner, NormalizedCorner, NormalizedCorner] = [
  { x: 0.08, y: 0.08 }, // top-left (a8)
  { x: 0.92, y: 0.08 }, // top-right (h8)
  { x: 0.92, y: 0.92 }, // bottom-right (h1)
  { x: 0.08, y: 0.92 }, // bottom-left (a1)
];

const CODE_TO_FEN_CHAR: Record<VisionPieceCode, string> = {
  empty: '',
  wP: 'P',
  wN: 'N',
  wB: 'B',
  wR: 'R',
  wQ: 'Q',
  wK: 'K',
  bP: 'p',
  bN: 'n',
  bB: 'b',
  bR: 'r',
  bQ: 'q',
  bK: 'k',
};

const FEN_CHAR_TO_CODE: Record<string, VisionPieceCode> = {
  P: 'wP',
  N: 'wN',
  B: 'wB',
  R: 'wR',
  Q: 'wQ',
  K: 'wK',
  p: 'bP',
  n: 'bN',
  b: 'bB',
  r: 'bR',
  q: 'bQ',
  k: 'bK',
};

export function fenToRows(fen: string): VisionPieceCode[][] {
  const boardPart = fen.split(' ')[0] || '8/8/8/8/8/8/8/8';
  const rows: VisionPieceCode[][] = [];
  for (const rankStr of boardPart.split('/').slice(0, 8)) {
    const row: VisionPieceCode[] = [];
    for (const ch of rankStr) {
      const n = Number(ch);
      if (!Number.isNaN(n) && n > 0) {
        for (let i = 0; i < n; i++) row.push('empty');
      } else {
        row.push(FEN_CHAR_TO_CODE[ch] || 'empty');
      }
    }
    while (row.length < 8) row.push('empty');
    rows.push(row.slice(0, 8));
  }
  while (rows.length < 8) rows.push(Array(8).fill('empty') as VisionPieceCode[]);
  return rows;
}

export function rowsToFen(rows: VisionPieceCode[][], turn: PieceColor = 'w', castling = 'KQkq'): string {
  const fenRanks = rows.slice(0, 8).map((row) => {
    let out = '';
    let emptyRun = 0;
    for (let c = 0; c < 8; c++) {
      const code = (row[c] || 'empty') as VisionPieceCode;
      const ch = CODE_TO_FEN_CHAR[code];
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
  return `${fenRanks.join('/')} ${turn} ${castling || '-'} - 0 1`;
}

export function parsePgnToPosition(pgnText: string): {
  valid: boolean;
  fen: string;
  moves: string[];
  error?: string;
} {
  try {
    const chess = new Chess();
    chess.loadPgn(pgnText.trim());
    return {
      valid: true,
      fen: chess.fen(),
      moves: chess.history(),
    };
  } catch (err) {
    return {
      valid: false,
      fen: '',
      moves: [],
      error: err instanceof Error ? err.message : 'Unable to parse PGN.',
    };
  }
}

// Solve 8x8 linear system Ax = b via Gaussian elimination with partial pivoting
function solveLinear8(A: number[][], b: number[]): number[] {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let maxRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[maxRow][col])) maxRow = r;
    }
    const tmp = M[col];
    M[col] = M[maxRow];
    M[maxRow] = tmp;

    const pivot = M[col][col] || 1e-12;
    for (let j = col; j <= n; j++) M[col][j] /= pivot;

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= n; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }
  return M.map((row) => row[n]);
}

// Compute 3x3 homography mapping dst (warped square) -> src (perspective quad)
export function computeHomography(
  dstPts: Array<{ x: number; y: number }>,
  srcPts: Array<{ x: number; y: number }>
): number[] {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const x = dstPts[i].x;
    const y = dstPts[i].y;
    const u = srcPts[i].x;
    const v = srcPts[i].y;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solveLinear8(A, b);
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function warpBoardCanvas(
  source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
  corners: [NormalizedCorner, NormalizedCorner, NormalizedCorner, NormalizedCorner],
  outSize = 512
): HTMLCanvasElement {
  const srcW =
    source instanceof HTMLVideoElement
      ? source.videoWidth || 640
      : source instanceof HTMLImageElement
        ? source.naturalWidth || source.width
        : source.width;
  const srcH =
    source instanceof HTMLVideoElement
      ? source.videoHeight || 480
      : source instanceof HTMLImageElement
        ? source.naturalHeight || source.height
        : source.height;

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = Math.max(1, srcW);
  srcCanvas.height = Math.max(1, srcH);
  const srcCtx = srcCanvas.getContext('2d');
  if (!srcCtx) return srcCanvas;
  srcCtx.drawImage(source, 0, 0, srcCanvas.width, srcCanvas.height);
  const srcData = srcCtx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);

  const dstPts = [
    { x: 0, y: 0 },
    { x: outSize, y: 0 },
    { x: outSize, y: outSize },
    { x: 0, y: outSize },
  ];
  const srcPts = corners.map((c) => ({ x: c.x * srcCanvas.width, y: c.y * srcCanvas.height }));
  const H = computeHomography(dstPts, srcPts);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outSize;
  outCanvas.height = outSize;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) return outCanvas;
  const outImg = outCtx.createImageData(outSize, outSize);

  const sPixels = srcData.data;
  const dPixels = outImg.data;
  const sw = srcCanvas.width;
  const sh = srcCanvas.height;

  for (let y = 0; y < outSize; y++) {
    for (let x = 0; x < outSize; x++) {
      const w = H[6] * x + H[7] * y + H[8];
      const sx = Math.round((H[0] * x + H[1] * y + H[2]) / (w || 1));
      const sy = Math.round((H[3] * x + H[4] * y + H[5]) / (w || 1));
      const dIdx = (y * outSize + x) * 4;
      if (sx >= 0 && sx < sw && sy >= 0 && sy < sh) {
        const sIdx = (sy * sw + sx) * 4;
        dPixels[dIdx] = sPixels[sIdx];
        dPixels[dIdx + 1] = sPixels[sIdx + 1];
        dPixels[dIdx + 2] = sPixels[sIdx + 2];
        dPixels[dIdx + 3] = 255;
      } else {
        dPixels[dIdx + 3] = 255;
      }
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

// Compute per-square pixel signature for local Live Physical Board Tracking delta detection
export function extractSquareOccupancyMap(warpedCanvas: HTMLCanvasElement): number[][] {
  const ctx = warpedCanvas.getContext('2d');
  if (!ctx) return Array.from({ length: 8 }, () => Array(8).fill(0));
  const size = warpedCanvas.width;
  const cell = Math.floor(size / 8);
  const img = ctx.getImageData(0, 0, size, size).data;

  const grid: number[][] = [];
  for (let r = 0; r < 8; r++) {
    const row: number[] = [];
    for (let c = 0; c < 8; c++) {
      // Measure edge/variance inside inner 60% of square to detect piece presence
      const x0 = Math.floor(c * cell + cell * 0.22);
      const x1 = Math.floor(c * cell + cell * 0.78);
      const y0 = Math.floor(r * cell + cell * 0.22);
      const y1 = Math.floor(r * cell + cell * 0.78);
      let sum = 0;
      let sumSq = 0;
      let count = 0;
      for (let y = y0; y < y1; y += 2) {
        for (let x = x0; x < x1; x += 2) {
          const i = (y * size + x) * 4;
          const lum = 0.299 * img[i] + 0.587 * img[i + 1] + 0.114 * img[i + 2];
          sum += lum;
          sumSq += lum * lum;
          count++;
        }
      }
      const mean = sum / Math.max(1, count);
      const variance = Math.max(0, sumSq / Math.max(1, count) - mean * mean);
      row.push(Math.round(Math.sqrt(variance)));
    }
    grid.push(row);
  }
  return grid;
}

export class LiveBoardTracker {
  private baselineSignatures: number[][] | null = null;
  private stableCounter = 0;
  private lastCandidateSignature: number[][] | null = null;

  reset(initialCanvas?: HTMLCanvasElement) {
    this.baselineSignatures = initialCanvas ? extractSquareOccupancyMap(initialCanvas) : null;
    this.stableCounter = 0;
    this.lastCandidateSignature = null;
  }

  // Compares live warped board frame against baseline and infers a legal chess move if stable
  processFrame(
    warpedCanvas: HTMLCanvasElement,
    currentFen: string
  ): { detectedMoveSan?: string; nextFen?: string; changedSquares: string[] } {
    const sig = extractSquareOccupancyMap(warpedCanvas);
    if (!this.baselineSignatures) {
      this.baselineSignatures = sig;
      return { changedSquares: [] };
    }

    const changedSquares: string[] = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (Math.abs(sig[r][c] - this.baselineSignatures[r][c]) > 14) {
          changedSquares.push(`${String.fromCharCode(97 + c)}${8 - r}`);
        }
      }
    }

    if (changedSquares.length < 2 || changedSquares.length > 4) {
      this.stableCounter = 0;
      this.lastCandidateSignature = null;
      return { changedSquares };
    }

    // Require 2 consecutive stable frames matching same changed squares
    if (this.lastCandidateSignature) {
      let maxDiff = 0;
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          maxDiff = Math.max(maxDiff, Math.abs(sig[r][c] - this.lastCandidateSignature[r][c]));
        }
      }
      if (maxDiff < 10) {
        this.stableCounter++;
      } else {
        this.stableCounter = 0;
      }
    }
    this.lastCandidateSignature = sig;

    if (this.stableCounter < 2 || !validateFenStrict(currentFen).valid) {
      return { changedSquares };
    }

    // Match changed squares against legal moves from currentFen
    const chess = new Chess(currentFen);
    const legal = chess.moves({ verbose: true });
    for (const mv of legal) {
      const fromHit = changedSquares.includes(mv.from);
      const toHit = changedSquares.includes(mv.to);
      if (fromHit && toHit) {
        chess.move(mv);
        this.baselineSignatures = sig;
        this.stableCounter = 0;
        this.lastCandidateSignature = null;
        return {
          detectedMoveSan: mv.san,
          nextFen: chess.fen(),
          changedSquares,
        };
      }
    }

    return { changedSquares };
  }
}
