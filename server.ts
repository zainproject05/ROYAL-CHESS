import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import { isAllowedCorsOrigin, resolveBackendAppUrl } from './src/backend/httpCors';
import { isServerSupabaseConfigured } from './src/backend/supabaseAdmin';
import {
  handleAuthorizedTimeoutSweep,
  handleChatSend,
  handleDiagnostics,
  handleGameAction,
  handleGameMove,
  handleMatchmakingJoin,
  handleMatchmakingLeave,
  handleRecoverActiveMatch,
  handleRoomEndpoint,
  handleTimeoutSweep,
} from './src/backend/gameHandlers';
import {
  handleAiProAnalyze,
  handleAiProExplain,
  handleAiProLock,
  handleAiProStatus,
  handleAiProTablebase,
  handleAiProUnlock,
  handleAiProVision,
} from './src/serverAiPro';

async function startServer() {
  const app = express();
  app.use('/api/ai-pro/vision', express.json({ limit: '5mb' }));
  app.use(express.json({ limit: '256kb' }));

  const server = http.createServer(app);

  // Authoritative timeout sweeper for local dev/preview (in Netlify prod, netlify/functions/timeout-cron runs periodically)
  if (isServerSupabaseConfigured) {
    const timer = setInterval(() => {
      void handleTimeoutSweep().catch(() => {});
    }, 30_000);
    timer.unref();
  }

  app.use('/api', (req, res, next) => {
    const allowedOrigin = isAllowedCorsOrigin(req.headers.origin);
    res.setHeader('Vary', 'Origin');
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-AI-Pro-Token, X-Cron-Secret'
      );
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      brand: 'ROYAL CHESS — Grandmaster Luxury Edition V9.0',
      appOrigin: resolveBackendAppUrl(),
      supabaseConfigured: isServerSupabaseConfigured,
      serverNowMs: Date.now(),
    });
  });

  app.get('/api/diagnostics', async (req, res) => {
    const r = await handleDiagnostics(req.headers.authorization);
    res.status(r.status).json(r.body);
  });

  app.post('/api/games/move', async (req, res) => {
    const r = await handleGameMove(req.headers.authorization, req.body);
    res.status(r.status).json(r.body);
  });

  app.post('/api/games/action', async (req, res) => {
    const r = await handleGameAction(req.headers.authorization, req.body);
    res.status(r.status).json(r.body);
  });

  app.post('/api/games/recover', async (req, res) => {
    const r = await handleRecoverActiveMatch(req.headers.authorization);
    res.status(r.status).json(r.body);
  });

  app.post('/api/games/timeout-sweep', async (req, res) => {
    const cronHeader =
      typeof req.headers['x-cron-secret'] === 'string' ? req.headers['x-cron-secret'] : undefined;
    const r = await handleAuthorizedTimeoutSweep(req.headers.authorization, cronHeader);
    res.status(r.status).json(r.body);
  });

  app.post('/api/matchmaking/join', async (req, res) => {
    const r = await handleMatchmakingJoin(req.headers.authorization, req.body);
    res.status(r.status).json(r.body);
  });

  app.post('/api/matchmaking/leave', async (req, res) => {
    const r = await handleMatchmakingLeave(req.headers.authorization);
    res.status(r.status).json(r.body);
  });

  const allowedRoomActions = ['create', 'join', 'get', 'ready', 'start', 'leave', 'challenge'] as const;
  app.post('/api/rooms/:action', async (req, res) => {
    const rawAction = req.params.action;
    if (!allowedRoomActions.includes(rawAction as (typeof allowedRoomActions)[number])) {
      res.status(404).json({ error: 'Unknown rooms action.' });
      return;
    }
    const action = rawAction as (typeof allowedRoomActions)[number];
    const r = await handleRoomEndpoint(action, req.headers.authorization, req.body || {});
    res.status(r.status).json(r.body);
  });

  app.post('/api/chat/send', async (req, res) => {
    const r = await handleChatSend(req.headers.authorization, req.body || {});
    res.status(r.status).json(r.body);
  });

  // AI PRO Universal Access Endpoints
  const makeAiCtx = (req: express.Request) => ({
    authHeader: req.headers.authorization,
    aiProToken: String(req.headers['x-ai-pro-token'] || ''),
    clientIp: req.ip || 'unknown',
    body: (req.body || {}) as Record<string, unknown>,
  });

  app.get('/api/ai-pro/status', async (req, res) => {
    const r = await handleAiProStatus(makeAiCtx(req));
    res.status(r.status).json(r.body);
  });

  app.post('/api/ai-pro/unlock', async (req, res) => {
    const r = await handleAiProUnlock(makeAiCtx(req));
    res.status(r.status).json(r.body);
  });

  app.post('/api/ai-pro/lock', async (req, res) => {
    const r = await handleAiProLock(makeAiCtx(req));
    res.status(r.status).json(r.body);
  });

  app.post('/api/ai-pro/analyze', async (req, res) => {
    const r = await handleAiProAnalyze(makeAiCtx(req));
    res.status(r.status).json(r.body);
  });

  app.post('/api/ai-pro/tablebase', async (req, res) => {
    const r = await handleAiProTablebase(makeAiCtx(req));
    res.status(r.status).json(r.body);
  });

  app.post('/api/ai-pro/explain', async (req, res) => {
    const r = await handleAiProExplain(makeAiCtx(req));
    res.status(r.status).json(r.body);
  });

  app.post('/api/ai-pro/vision', async (req, res) => {
    const r = await handleAiProVision(makeAiCtx(req));
    res.status(r.status).json(r.body);
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (isProd && fs.existsSync(path.resolve(process.cwd(), 'dist'))) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const PORT = Number(process.env.PORT || 3000);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`ROYAL CHESS server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ROYAL CHESS server:', err);
  process.exit(1);
});
