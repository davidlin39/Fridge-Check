/**
 * Supabase client — auth + Postgres data access.
 *
 * Only the *publishable* key is used here; it is safe to embed in the app
 * because Row Level Security enforces per-user access. The service-role key
 * must never appear in this codebase. Sessions persist in AsyncStorage and
 * refresh automatically.
 */

import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

// AsyncStorage hits `window.localStorage` on web — during SSR there is no
// window, so swap in a no-op store. Sessions simply aren't persisted for
// static web renders.
const storage =
  typeof window === 'undefined'
    ? {
        getItem: async () => null,
        setItem: async () => undefined,
        removeItem: async () => undefined,
      }
    : AsyncStorage;

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/** True when the project is configured (both env vars present). */
export const supabaseConfigured = Boolean(url && key);

if (!supabaseConfigured) {
  // Surfaced as a friendly error on the auth screens rather than a crash.
  console.warn('Supabase is not configured — set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY.');
}

export const supabase = createClient(url ?? 'https://placeholder.supabase.co', key ?? 'placeholder', {
  auth: {
    storage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

/** Current access token for backend calls; null when signed out. */
export async function getAccessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

/** Current user id; null when signed out. */
export async function getUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user?.id ?? null;
}
