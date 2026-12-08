import type { Context } from '@netlify/functions';
import { netlifyJsonResponse, netlifyPreflightResponse } from '../../src/backend/httpCors';
import {
  handleAiProAnalyze,
  handleAiProExplain,
  handleAiProLock,
  handleAiProStatus,
  handleAiProTablebase,
  handleAiProUnlock,
  handleAiProVision,
} from '../../src/serverAiPro';

export default async function handler(req: Request, context: Context) {
  if (req.method === 'OPTIONS') {
    return netlifyPreflightResponse(req);
  }

  const url = new URL(req.url);
  const tail = url.pathname.split('/').filter(Boolean).pop() || '';

  if (tail === 'status') {
    if (req.method !== 'GET' && req.method !== 'POST') {
      return netlifyJsonResponse(req, { error: 'Method not allowed.' }, 405);
    }
  } else if (['unlock', 'lock', 'analyze', 'tablebase', 'explain', 'vision'].includes(tail)) {
    if (req.method !== 'POST') {
      return netlifyJsonResponse(req, { error: 'Method not allowed.' }, 405);
    }
  } else {
    return netlifyJsonResponse(req, { error: 'Unknown AI PRO endpoint.' }, 404);
  }

  const body =
    req.method === 'POST' ? ((await req.json().catch(() => ({}))) as Record<string, unknown>) : {};

  const ctx = {
    authHeader: req.headers.get('authorization') || undefined,
    aiProToken: req.headers.get('x-ai-pro-token') || undefined,
    clientIp: context.ip || req.headers.get('x-forwarded-for') || 'unknown',
    body,
  };

  let res;
  if (tail === 'status') res = await handleAiProStatus(ctx);
  else if (tail === 'unlock') res = await handleAiProUnlock(ctx);
  else if (tail === 'lock') res = await handleAiProLock(ctx);
  else if (tail === 'analyze') res = await handleAiProAnalyze(ctx);
  else if (tail === 'tablebase') res = await handleAiProTablebase(ctx);
  else if (tail === 'explain') res = await handleAiProExplain(ctx);
  else res = await handleAiProVision(ctx);

  return netlifyJsonResponse(req, res.body, res.status);
}
