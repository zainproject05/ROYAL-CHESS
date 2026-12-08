import type { Context } from '@netlify/functions';
import { handleChatSend } from '../../src/backend/gameHandlers';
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
  if (tail && tail !== 'send' && tail !== 'chat') {
    return netlifyJsonResponse(req, { error: 'Unknown chat endpoint.' }, 404);
  }
  const auth = req.headers.get('authorization') || undefined;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const res = await handleChatSend(auth, body);
  return netlifyJsonResponse(req, res.body, res.status);
}
