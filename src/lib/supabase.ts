import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import {
  buildOAuthRedirectUrl,
  stripProcessedOAuthParams,
  SUPABASE_PROJECT_REF,
} from '../shared/urlConfig';

const EXPECTED_PROJECT_REF = SUPABASE_PROJECT_REF;

const supabaseUrl =
  (typeof import.meta !== 'undefined' && import.meta.env
    ? (import.meta.env.VITE_SUPABASE_URL as string | undefined)
    : undefined)?.trim() || '';
const supabaseKey =
  (typeof import.meta !== 'undefined' && import.meta.env
    ? (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)
    : undefined)?.trim() || '';

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseKey &&
    !supabaseUrl.includes('YOUR_PROJECT_REF') &&
    !supabaseKey.includes('YOUR_PUBLISHABLE_KEY')
);

export function getSupabaseConfigInfo(): {
  configured: boolean;
  expectedProjectRef: string;
  configuredProjectRef: string | null;
  projectRefMatches: boolean;
} {
  let configuredProjectRef: string | null = null;
  try {
    if (supabaseUrl) {
      configuredProjectRef = new URL(supabaseUrl).hostname.split('.')[0] || null;
    }
  } catch {
    configuredProjectRef = null;
  }
  return {
    configured: isSupabaseConfigured,
    expectedProjectRef: EXPECTED_PROJECT_REF,
    configuredProjectRef,
    projectRefMatches: configuredProjectRef === EXPECTED_PROJECT_REF,
  };
}

let clientInstance: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!clientInstance) {
    clientInstance = createClient(supabaseUrl, supabaseKey, {
      auth: {
        flowType: 'pkce',
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
      realtime: {
        params: {
          eventsPerSecond: 15,
        },
      },
    });
  }
  return clientInstance;
}

export async function getAccessToken(): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return data.session?.access_token ?? null;
}

export function isEmbeddedIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function getCurrentOAuthRedirectUrl(): string {
  const browserOrigin = typeof window !== 'undefined' ? window.location.origin : undefined;
  const viteAppUrl = (import.meta.env.VITE_APP_URL as string | undefined)?.trim();
  return buildOAuthRedirectUrl(browserOrigin, viteAppUrl);
}

/**
 * Awaits Supabase's built-in PKCE initialization (`detectSessionInUrl: true`) once,
 * cleans processed OAuth query/hash params from the browser URL so reloads never
 * re-attempt code exchange, and returns the initialized session + any OAuth error.
 */
export async function resolveInitialSupabaseSession(client: SupabaseClient): Promise<{
  session: Session | null;
  oauthError: string | null;
}> {
  const { data, error } = await client.auth.getSession();
  let oauthError: string | null = error?.message || null;

  if (typeof window !== 'undefined') {
    const cleaned = stripProcessedOAuthParams(window.location.href);
    if (cleaned.oauthError && !oauthError) {
      oauthError = cleaned.oauthError;
    }
    if (cleaned.hadOAuthParams && cleaned.cleanedHref !== window.location.href) {
      window.history.replaceState({}, document.title, cleaned.cleanedHref);
    }
  }

  return {
    session: data.session ?? null,
    oauthError,
  };
}

export async function signInWithGoogleOAuth(): Promise<{
  mode: 'redirect' | 'external_tab';
  url?: string;
}> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error(
      'Supabase is not configured yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to enable Google Sign-In and online multiplayer.'
    );
  }
  const redirectTo = getCurrentOAuthRedirectUrl();
  const embedded = isEmbeddedIframe();

  const { data, error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      skipBrowserRedirect: embedded,
      queryParams: {
        access_type: 'offline',
        prompt: 'select_account',
      },
    },
  });

  if (error) {
    throw new Error(error.message);
  }

  if (embedded && data?.url) {
    return { mode: 'external_tab', url: data.url };
  }
  return { mode: 'redirect', url: data?.url };
}

export async function signOutSupabase(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client.auth.signOut();
  if (error) {
    throw new Error(error.message);
  }
}
