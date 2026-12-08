import { BOT_LEVELS } from '../shared/catalog';
import type { BotDifficulty } from '../shared/chessTypes';
import { perfMonitor } from './perfMonitor';

interface EngineResponse {
  requestId: string;
  bestMove: {
    from: string;
    to: string;
    promotion?: 'q' | 'r' | 'b' | 'n';
    san: string;
  } | null;
  evalCp: number;
  cancelled?: boolean;
  error?: string;
}

export class BotWorkerController {
  private worker: Worker | null = null;
  private pending = new Map<string, (res: EngineResponse) => void>();
  private latestRequestId = '';

  private ensureWorker(): Worker | null {
    if (typeof Worker === 'undefined') return null;
    if (!this.worker) {
      perfMonitor.setStockfishState('loading');
      this.worker = new Worker(new URL('../workers/chessEngine.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (ev: MessageEvent<EngineResponse>) => {
        const cb = this.pending.get(ev.data.requestId);
        if (cb) {
          this.pending.delete(ev.data.requestId);
          cb(ev.data);
        }
        if (this.pending.size === 0) {
          perfMonitor.setStockfishState('idle');
        }
      };
    }
    return this.worker;
  }

  async computeBestMove(fen: string, difficulty: BotDifficulty): Promise<EngineResponse> {
    const spec = BOT_LEVELS.find((b) => b.id === difficulty) || BOT_LEVELS[2];
    const worker = this.ensureWorker();
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    this.latestRequestId = requestId;

    if (!worker) {
      return { requestId, bestMove: null, evalCp: 0, error: 'WebWorker unavailable.' };
    }

    perfMonitor.setStockfishState('analyzing');
    return new Promise((resolve) => {
      this.pending.set(requestId, (res) => {
        if (requestId !== this.latestRequestId) {
          resolve({ ...res, cancelled: true });
        } else {
          resolve(res);
        }
      });
      worker.postMessage({
        requestId,
        fen,
        depth: spec.depth,
        randomness: spec.randomness,
      });
    });
  }

  async evaluatePosition(fen: string): Promise<EngineResponse> {
    return this.computeBestMove(fen, 'advanced');
  }

  cancelPending(): void {
    this.latestRequestId = `cancelled_${Date.now()}`;
    for (const [reqId, resolve] of this.pending.entries()) {
      resolve({ requestId: reqId, bestMove: null, evalCp: 0, cancelled: true });
    }
    this.pending.clear();
    perfMonitor.setStockfishState(this.worker ? 'idle' : 'terminated');
  }

  terminate(): void {
    this.cancelPending();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    perfMonitor.setStockfishState('terminated');
  }

  isRunning(): boolean {
    return this.worker !== null;
  }
}

export const botController = new BotWorkerController();
