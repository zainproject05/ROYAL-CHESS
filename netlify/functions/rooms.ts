import type { Context } from '@netlify/functions';
import { handleRoomEndpoint } from '../../src/backend/gameHandlers';

export default async function handler(req: Request, _context: Context) {
  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed.' }, { status: 405 });
  }
  const url = new URL(req.url);
  const tail = url.pathname.split('/').filter(Boolean).pop() || '';
  const auth = req.headers.get('authorization') || undefined;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  const allowed = ['create', 'join', 'get', 'ready', 'start', 'leave', 'challenge'] as const;
  if (!allowed.includes(tail as (typeof allowed)[number])) {
    return Response.json({ error: 'Unknown rooms action.' }, { status: 404 });
  }

  const res = await handleRoomEndpoint(tail as (typeof allowed)[number], auth, body);
  return Response.json(res.body, { status: res.status });
}
