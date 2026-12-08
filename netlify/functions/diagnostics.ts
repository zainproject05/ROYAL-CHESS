import type { Context } from '@netlify/functions';
import { handleDiagnostics } from '../../src/backend/gameHandlers';

export default async function handler(req: Request, _context: Context) {
  if (req.method !== 'GET') {
    return Response.json({ error: 'Method not allowed.' }, { status: 405 });
  }
  const auth = req.headers.get('authorization') || undefined;
  const res = await handleDiagnostics(auth);
  return Response.json(res.body, { status: res.status });
}
