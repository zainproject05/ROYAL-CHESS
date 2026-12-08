import type { Context } from '@netlify/functions';
import { handleRoomEndpoint } from '../../src/backend/gameHandlers';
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

  const allowed = ['create', 'join', 'get', 'ready', 'start', 'leave', 'challenge'] as const;
  if (!allowed.includes(tail as (typeof allowed)[number])) {
    return netlifyJsonResponse(req, { error: 'Unknown rooms action.' }, 404);
  }

  const res = await handleRoomEndpoint(tail as (typeof allowed)[number], auth, body);
  return netlifyJsonResponse(req, res.body, res.status);
}
