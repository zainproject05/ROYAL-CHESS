import { BOT_LEVELS } from '../shared/catalog';
import type { BotDifficulty } from '../shared/chessTypes';

interface EngineResponse {
  requestId: string;
  bestMove: {
    from: string;
    to: string;
    promotion?: 'q' | 'r' | 'b' | 'n';
    san: string;
  } | null;
  evalCp: number;
  error?: string;
}

class BotWorkerController {
  private worker: Worker | null = null;
  private pending = new Map<string, (res: EngineResponse) => void>();

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('../workers/chessEngine.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (ev: MessageEvent<EngineResponse>) => {
        const cb = this.pending.get(ev.data.requestId);
        if (cb) {
          this.pending.delete(ev.data.requestId);
          cb(ev.data);
        }
      };
    }
    return this.worker;
  }

  async computeBestMove(fen: string, difficulty: BotDifficulty): Promise<EngineResponse> {
    const spec = BOT_LEVELS.find((b) => b.id === difficulty) || BOT_LEVELS[2];
    const worker = this.ensureWorker();
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    return new Promise((resolve) => {
      this.pending.set(requestId, resolve);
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
}

export const botController = new BotWorkerController();
