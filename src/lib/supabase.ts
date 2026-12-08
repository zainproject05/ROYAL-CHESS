import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const EXPECTED_PROJECT_REF = 'sawghziqrnrzeaylpykg';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
const supabaseKey =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim() || '';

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
  const redirectTo = `${window.location.origin}${window.location.pathname}${window.location.search}`;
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
