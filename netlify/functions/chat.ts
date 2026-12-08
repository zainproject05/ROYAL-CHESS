import type { Context } from '@netlify/functions';
import { handleChatSend } from '../../src/backend/gameHandlers';

export default async function handler(req: Request, _context: Context) {
  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed.' }, { status: 405 });
  }
  const url = new URL(req.url);
  const tail = url.pathname.split('/').filter(Boolean).pop() || '';
  if (tail && tail !== 'send' && tail !== 'chat') {
    return Response.json({ error: 'Unknown chat endpoint.' }, { status: 404 });
  }
  const auth = req.headers.get('authorization') || undefined;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const res = await handleChatSend(auth, body);
  return Response.json(res.body, { status: res.status });
}
