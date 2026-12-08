import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Lightweight runtime Stockfish binary presence check with ZERO `@google/genai`
 * or `stockfish` package graph imports, keeping diagnostics & API bundles lean.
 */
export function resolveStockfishEnginePath(): string | null {
  const moduleDir = (() => {
    try {
      return path.dirname(fileURLToPath(import.meta.url));
    } catch {
      return process.cwd();
    }
  })();

  const candidates = [
    path.resolve(process.cwd(), 'node_modules/stockfish/bin/stockfish-19-lite-single.js'),
    path.resolve('/var/task/node_modules/stockfish/bin/stockfish-19-lite-single.js'),
    path.resolve(moduleDir, '../node_modules/stockfish/bin/stockfish-19-lite-single.js'),
    path.resolve(moduleDir, '../../node_modules/stockfish/bin/stockfish-19-lite-single.js'),
    path.resolve(moduleDir, '../../../node_modules/stockfish/bin/stockfish-19-lite-single.js'),
  ];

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
