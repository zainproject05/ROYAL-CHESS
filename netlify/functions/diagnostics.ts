import type { Context } from '@netlify/functions';
import { handleDiagnostics } from '../../src/backend/gameHandlers';
import { netlifyJsonResponse, netlifyPreflightResponse } from '../../src/backend/httpCors';

export default async function handler(req: Request, _context: Context) {
  if (req.method === 'OPTIONS') {
    return netlifyPreflightResponse(req);
  }
  if (req.method !== 'GET') {
    return netlifyJsonResponse(req, { error: 'Method not allowed.' }, 405);
  }
  const auth = req.headers.get('authorization') || undefined;
  const res = await handleDiagnostics(auth);
  return netlifyJsonResponse(req, res.body, res.status);
}
