/**
 * Auth deep-link helpers.
 *
 * `Linking.createURL` resolves the right base for each environment:
 *   - dev/production build  → `fridgecheck://<path>`
 *   - Expo Go               → `exp://<host>:<port>/--/<path>`
 *   - web dev               → `https://localhost:8081/<path>`
 *
 * Every URL passed to Supabase (`emailRedirectTo`, `redirectTo`) must be
 * added to the project's Redirect URLs allowlist, so they are built here
 * in one place rather than hardcoded per environment.
 */

import * as Linking from 'expo-linking';

/** Where sign-up confirmations (and other auth emails) land in-app. */
export function authCallbackUrl(): string {
  return Linking.createURL('auth/callback');
}

/** Where password-recovery emails land — handled by the reset screen. */
export function resetPasswordUrl(): string {
  return Linking.createURL('reset-password');
}

export interface ParsedAuthLink {
  /** PKCE authorization code, when Supabase sends one in the query. */
  code: string | null;
  /** Implicit-flow token pair (URL fragment). */
  accessToken: string | null;
  refreshToken: string | null;
  /** Link purpose: 'signup' | 'recovery' | 'magiclink' | 'invite' … */
  type: string | null;
  /** Failure from Supabase error params (expired/invalid links). */
  error: string | null;
}

function paramsFrom(input: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const kv of input.split('&')) {
    if (!kv) continue;
    const eq = kv.indexOf('=');
    const k = eq === -1 ? kv : kv.slice(0, eq);
    const v = eq === -1 ? '' : kv.slice(eq + 1);
    try {
      out[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' '));
    } catch {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Parses a Supabase auth redirect URL. Credentials may arrive in the query
 * (PKCE `code`) or the fragment (implicit `access_token`), and failures in
 * either (`error`, `error_description`) — merge both.
 *
 * Never log the return value or the input URL: both can contain tokens.
 */
export function parseAuthLink(url: string): ParsedAuthLink {
  const [head, hash] = url.split('#', 2);
  const query = head.includes('?') ? paramsFrom(head.split('?')[1]) : {};
  const fragment = hash ? paramsFrom(hash) : {};
  // Fragment wins on collision — that is where Supabase puts auth payloads.
  const merged = { ...query, ...fragment };

  const error =
    merged.error_description ??
    merged.error ??
    (merged.error_code ? `error: ${merged.error_code}` : null);

  return {
    code: merged.code ?? null,
    accessToken: merged.access_token ?? null,
    refreshToken: merged.refresh_token ?? null,
    type: merged.type ?? null,
    error,
  };
}
