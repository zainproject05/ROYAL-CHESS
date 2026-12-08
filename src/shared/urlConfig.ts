export const PRODUCTION_APP_ORIGIN = 'https://royalchesszenn.netlify.app';
export const PRODUCTION_OAUTH_REDIRECT_URL = `${PRODUCTION_APP_ORIGIN}/`;

export const SUPABASE_PROJECT_REF = 'sawghziqrnrzeaylpykg';
export const SUPABASE_PROJECT_URL = `https://${SUPABASE_PROJECT_REF}.supabase.co`;
export const SUPABASE_GOOGLE_CALLBACK_URL = `${SUPABASE_PROJECT_URL}/auth/v1/callback`;

const LOCAL_DEV_HOST_RE = /^(localhost|127\.0\.0\.1)$/i;
const NETLIFY_PREVIEW_HOST_RE = /^[a-z0-9-]+--royalchesszenn\.netlify\.app$/i;
const CLOUD_RUN_PREVIEW_HOST_RE = /^ais-(dev|pre)-[a-z0-9-]+\.[a-z0-9-]+\.run\.app$/i;

export function isLocalDevOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    return parsed.protocol === 'http:' && LOCAL_DEV_HOST_RE.test(parsed.hostname);
  } catch {
    return false;
  }
}

export function isApprovedAppOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    const normalized = parsed.origin;
    if (normalized === PRODUCTION_APP_ORIGIN) return true;
    if (isLocalDevOrigin(normalized)) return true;
    if (parsed.protocol !== 'https:') return false;
    if (NETLIFY_PREVIEW_HOST_RE.test(parsed.hostname)) return true;
    if (CLOUD_RUN_PREVIEW_HOST_RE.test(parsed.hostname)) return true;
    return false;
  } catch {
    return false;
  }
}

/**
 * Resolves the authoritative application origin for browser OAuth redirects and invitation URLs.
 * - Preserves approved active origins (official production domain, Netlify deploy previews, Cloud Run previews, local dev).
 * - Resolves any unapproved or invalid origin to https://royalchesszenn.netlify.app.
 * - Never falls back to localhost when currentOrigin is absent or unrecognized.
 */
export function resolveAppOrigin(currentOrigin?: string | null, configuredAppUrl?: string | null): string {
  const cleanCurrent = String(currentOrigin || '').trim();
  if (cleanCurrent) {
    try {
      const parsed = new URL(cleanCurrent);
      if (isApprovedAppOrigin(parsed.origin)) {
        return parsed.origin;
      }
    } catch {
      // Fall through to configured/production origin
    }
  }

  const cleanConfigured = String(configuredAppUrl || '').trim();
  if (cleanConfigured) {
    try {
      const parsed = new URL(cleanConfigured);
      if (!isLocalDevOrigin(parsed.origin) && isApprovedAppOrigin(parsed.origin)) {
        return parsed.origin;
      }
    } catch {
      // Fall through to official production domain
    }
  }

  return PRODUCTION_APP_ORIGIN;
}

/**
 * Builds the canonical Google OAuth redirect URL (always clean root `/` with no query string)
 * so Supabase Redirect URL matching never falls back to a stale Site URL.
 */
export function buildOAuthRedirectUrl(
  currentOrigin?: string | null,
  configuredAppUrl?: string | null
): string {
  return `${resolveAppOrigin(currentOrigin, configuredAppUrl)}/`;
}

/**
 * Builds a shareable private room invitation URL on the resolved app origin.
 */
export function buildRoomInviteUrl(
  roomCode: string,
  currentOrigin?: string | null,
  configuredAppUrl?: string | null
): string {
  const cleanCode = String(roomCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const origin = resolveAppOrigin(currentOrigin, configuredAppUrl);
  return `${origin}/?room=${encodeURIComponent(cleanCode)}`;
}

const OAUTH_QUERY_KEYS = ['code', 'state', 'error', 'error_code', 'error_description'];

/**
 * Removes processed OAuth PKCE query/hash parameters after session initialization
 * while preserving non-OAuth parameters such as `?room=CODE`.
 */
export function stripProcessedOAuthParams(currentHref: string): {
  cleanedHref: string;
  hadOAuthParams: boolean;
  oauthError: string | null;
} {
  try {
    const url = new URL(currentHref);
    let hadOAuthParams = false;
    let oauthError: string | null = null;

    const errDesc = url.searchParams.get('error_description') || url.searchParams.get('error');
    if (errDesc) {
      oauthError = errDesc;
    }

    for (const key of OAUTH_QUERY_KEYS) {
      if (url.searchParams.has(key)) {
        hadOAuthParams = true;
        url.searchParams.delete(key);
      }
    }

    if (url.hash) {
      const hashRaw = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash;
      const hashParams = new URLSearchParams(hashRaw);
      const hashHasOAuth =
        hashParams.has('access_token') ||
        hashParams.has('refresh_token') ||
        hashParams.has('error') ||
        hashParams.has('error_description');
      if (hashHasOAuth) {
        hadOAuthParams = true;
        if (!oauthError) {
          oauthError = hashParams.get('error_description') || hashParams.get('error');
        }
        url.hash = '';
      }
    }

    return {
      cleanedHref: url.toString(),
      hadOAuthParams,
      oauthError,
    };
  } catch {
    return {
      cleanedHref: currentHref,
      hadOAuthParams: false,
      oauthError: null,
    };
  }
}
