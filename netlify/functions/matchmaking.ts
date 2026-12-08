import type { Context } from '@netlify/functions';
import { handleMatchmakingJoin, handleMatchmakingLeave } from '../../src/backend/gameHandlers';
import { netlifyJsonResponse, netlifyPreflightResponse } from '../../src/backend/httpCors';

export default async function handler(req: Request, _context: Context) {
  if (req.method === 'OPTIONS') {
    return netlifyPreflightResponse(req);
  }
  if (req.method !== 'POST') {
    return netlifyJsonResponse(req, { error: 'Method not allowed.' }, 405);
  }
  const url = new URL(req.url);
  const tail = url.pathname.split('/').filter(Boolean).pop() || '';
  const auth = req.headers.get('authorization') || undefined;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  let res;
  if (tail === 'leave') res = await handleMatchmakingLeave(auth);
  else if (tail === 'join') res = await handleMatchmakingJoin(auth, body);
  else res = { status: 404, body: { error: 'Unknown matchmaking endpoint.' } };

  return netlifyJsonResponse(req, res.body, res.status);
}
