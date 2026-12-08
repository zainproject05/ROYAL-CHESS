import { isApprovedAppOrigin, PRODUCTION_APP_ORIGIN } from '../shared/urlConfig';

export function resolveBackendAppUrl(): string {
  const raw = String(process.env.APP_URL || '').trim();
  if (!raw) return PRODUCTION_APP_ORIGIN;
  try {
    const parsed = new URL(raw);
    if (isApprovedAppOrigin(parsed.origin)) {
      return parsed.origin;
    }
    return PRODUCTION_APP_ORIGIN;
  } catch {
    return PRODUCTION_APP_ORIGIN;
  }
}

export function isAllowedCorsOrigin(origin: string | undefined): string | null {
  if (!origin) return null;
  const trimmed = origin.trim();
  try {
    const parsed = new URL(trimmed);
    if (isApprovedAppOrigin(parsed.origin)) {
      return parsed.origin;
    }
    const configured = resolveBackendAppUrl();
    if (parsed.origin === configured) {
      return parsed.origin;
    }
  } catch {
    return null;
  }
  return null;
}

export function buildCorsHeaders(req: Request): Record<string, string> {
  const allowedOrigin = isAllowedCorsOrigin(req.headers.get('origin') || undefined);
  const headers: Record<string, string> = {
    Vary: 'Origin',
  };
  if (allowedOrigin) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, X-AI-Pro-Token, X-Cron-Secret';
  }
  return headers;
}

export function netlifyJsonResponse(
  req: Request,
  body: Record<string, unknown>,
  status = 200
): Response {
  return Response.json(body, {
    status,
    headers: buildCorsHeaders(req),
  });
}

export function netlifyPreflightResponse(req: Request): Response {
  return new Response(null, {
    status: 204,
    headers: buildCorsHeaders(req),
  });
}
