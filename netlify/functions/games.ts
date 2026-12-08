import type { Context } from '@netlify/functions';
import {
  handleAuthorizedTimeoutSweep,
  handleGameAction,
  handleGameMove,
  handleRecoverActiveMatch,
} from '../../src/backend/gameHandlers';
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
  const cronSecret = req.headers.get('x-cron-secret') || undefined;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  let res;
  if (tail === 'move') res = await handleGameMove(auth, body);
  else if (tail === 'action') res = await handleGameAction(auth, body);
  else if (tail === 'recover') res = await handleRecoverActiveMatch(auth);
  else if (tail === 'timeout-sweep') res = await handleAuthorizedTimeoutSweep(auth, cronSecret);
  else res = { status: 404, body: { error: 'Unknown games endpoint.' } };

  return netlifyJsonResponse(req, res.body, res.status);
}
