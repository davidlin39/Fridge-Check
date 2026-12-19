/**
 * Authentication state: wraps Supabase Auth and exposes the session plus
 * sign-in/up/out, password reset, and account deletion to the rest of the
 * app. The app store mounts only while a session exists, so per-user state
 * can never bleed between accounts.
 */

import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Session } from '@supabase/supabase-js';

import { authCallbackUrl, resetPasswordUrl } from '@/lib/auth-links';
import { supabase, supabaseConfigured } from '@/lib/supabase';
import { clearLocalStateForSignOut } from '@/lib/local-state';
import { clearRecipeSessionCache } from '@/services/recipes';

export const GUEST_USER_ID = 'guest-demo';

let guestActive = false;

/** True when the user is exploring in local guest demo mode. */
export function isGuestSession(): boolean {
  return guestActive;
}

export interface AuthStore {
  session: Session | null;
  /** True when exploring locally in guest demo mode (no account needed). */
  isGuest: boolean;
  /** True while the persisted session is being restored on launch. */
  loading: boolean;
  /** True when Supabase env vars are missing. */
  configured: boolean;
  userId: string | null;
  email: string | null;
  displayName: string | null;
  enterGuestMode: () => void;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<'confirm-email' | 'signed-in'>;
  signOut: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  /** Completes the recovery flow after the deep link is handled. */
  updatePassword: (password: string) => Promise<void>;
  deleteAccount: () => Promise<void>;
}

const AuthContext = createContext<AuthStore | null>(null);

function authError(err: { message?: string } | null): Error {
  return new Error(err?.message ?? 'Something went wrong. Please try again.');
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [isGuest, setIsGuest] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      if (next) {
        guestActive = false;
        setIsGuest(false);
      }
      setLoading(false);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const store = useMemo<AuthStore>(() => {
    const user = session?.user ?? null;
    const displayName = isGuest
      ? 'Guest'
      : (user?.user_metadata?.display_name as string | undefined) ??
        user?.email?.split('@')[0] ??
        null;

    return {
      session,
      isGuest,
      loading,
      configured: supabaseConfigured,
      userId: isGuest ? GUEST_USER_ID : (user?.id ?? null),
      email: isGuest ? 'demo@fridgecheck.app' : (user?.email ?? null),
      displayName,
      enterGuestMode: () => {
        guestActive = true;
        setIsGuest(true);
      },
      signIn: async (email, password) => {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw authError(error);
      },
      signUp: async (email, password) => {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { display_name: email.split('@')[0] },
            // Environment-aware: fridgecheck:// in builds, exp:// in Expo Go.
            emailRedirectTo: authCallbackUrl(),
          },
        });
        if (error) throw authError(error);
        // Email confirmation enabled → no session until the link is clicked.
        return data.session ? 'signed-in' : 'confirm-email';
      },
      signOut: async () => {
        clearRecipeSessionCache();
        await clearLocalStateForSignOut();
        if (guestActive) {
          guestActive = false;
          setIsGuest(false);
          return;
        }
        const { error } = await supabase.auth.signOut();
        if (error) throw authError(error);
      },
      sendPasswordReset: async (email) => {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: resetPasswordUrl(),
        });
        if (error) throw authError(error);
      },
      updatePassword: async (password) => {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw authError(error);
      },
      deleteAccount: async () => {
        if (guestActive) {
          await clearLocalStateForSignOut();
          guestActive = false;
          setIsGuest(false);
          return;
        }
        const { error } = await supabase.rpc('delete_account');
        if (error) throw authError(error);
        await clearLocalStateForSignOut();
        await supabase.auth.signOut();
      },
    };
  }, [session, isGuest, loading]);

  return <AuthContext.Provider value={store}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthStore {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
