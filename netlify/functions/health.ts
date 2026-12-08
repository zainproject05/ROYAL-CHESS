import type { Context } from '@netlify/functions';
import { isServerSupabaseConfigured } from '../../src/backend/supabaseAdmin';

export default async function handler(req: Request, _context: Context) {
  if (req.method !== 'GET') {
    return Response.json({ error: 'Method not allowed.' }, { status: 405 });
  }
  return Response.json({
    ok: true,
    brand: 'ROYAL CHESS — Grandmaster Luxury Edition V8.0',
    supabaseConfigured: isServerSupabaseConfigured,
    serverNowMs: Date.now(),
  });
}
