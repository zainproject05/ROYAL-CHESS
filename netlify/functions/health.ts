import type { Context } from '@netlify/functions';
import {
  netlifyJsonResponse,
  netlifyPreflightResponse,
  resolveBackendAppUrl,
} from '../../src/backend/httpCors';
import { isServerSupabaseConfigured } from '../../src/backend/supabaseAdmin';

export default async function handler(req: Request, _context: Context) {
  if (req.method === 'OPTIONS') {
    return netlifyPreflightResponse(req);
  }
  if (req.method !== 'GET') {
    return netlifyJsonResponse(req, { error: 'Method not allowed.' }, 405);
  }
  return netlifyJsonResponse(req, {
    ok: true,
    brand: 'ROYAL CHESS — Grandmaster Luxury Edition V9.0',
    appOrigin: resolveBackendAppUrl(),
    supabaseConfigured: isServerSupabaseConfigured,
    serverNowMs: Date.now(),
  });
}
