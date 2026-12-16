/**
 * Auth callback — `fridgecheck://auth/callback` (or the `exp://…` Expo Go
 * equivalent). Supabase email links (sign-up confirmation, magic link,
 * invite) redirect here carrying either a PKCE `code` query param or an
 * implicit `#access_token=…` fragment; both are exchanged for a session,
 * then the user lands on Home.
 *
 * Recovery links go straight to /reset-password (its own redirectTo), but
 * an implicit `type=recovery` landing here is forwarded for safety.
 *
 * The raw URL and parsed tokens are never logged.
 */

import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useURL } from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Brand } from '@/constants/theme';
import { parseAuthLink } from '@/lib/auth-links';
import { supabase } from '@/lib/supabase';

type Status = 'working' | 'failed';

export default function AuthCallbackScreen() {
  const params = useLocalSearchParams<{ code?: string; error?: string }>();
  // Cold start + warm-start deep links; includes the fragment expo-router
  // strips from route params.
  const url = useURL();
  const processed = useRef<string | null>(null);
  const [status, setStatus] = useState<Status>('working');
  const [message, setMessage] = useState('Confirming your link…');

  useEffect(() => {
    let cancelled = false;

    const fail = (msg: string) => {
      if (!cancelled) {
        setStatus('failed');
        setMessage(msg);
      }
    };

    const run = async () => {
      const link = url ? parseAuthLink(url) : null;
      const code = params.code ?? link?.code ?? null;

      // Expired/invalid link — Supabase attaches error params instead.
      if (link?.error || params.error) {
        fail('This link is invalid or has expired. Request a new one and try again.');
        return;
      }

      try {
        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw new Error(error.message);
          if (!cancelled) router.replace('/');
          return;
        }
        if (link?.accessToken && link?.refreshToken) {
          const { error } = await supabase.auth.setSession({
            access_token: link.accessToken,
            refresh_token: link.refreshToken,
          });
          if (error) throw new Error(error.message);
          if (!cancelled) {
            router.replace(link.type === 'recovery' ? '/reset-password' : '/');
          }
          return;
        }
        // No credentials in the link — already signed in (e.g. link reused).
        const { data } = await supabase.auth.getSession();
        if (data.session) {
          if (!cancelled) router.replace('/');
          return;
        }
        fail('This link is missing its sign-in token. Request a new one and try again.');
      } catch (err) {
        fail(
          err instanceof Error
            ? err.message
            : 'This link is invalid or has expired. Request a new one and try again.',
        );
      }
    };

    // Expo Router delivers params a tick after mount; the URL likewise.
    if (params.code || url) {
      const key = `${params.code ?? ''}|${url ?? ''}`;
      if (processed.current === key) return;
      processed.current = key;
      void run();
    }
    return () => {
      cancelled = true;
    };
  }, [params.code, params.error, url]);

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.inner}>
        <View style={styles.mark}>
          <Ionicons
            name={status === 'failed' ? 'alert-circle-outline' : 'mail-outline'}
            size={30}
            color="#FFFFFF"
          />
        </View>
        {status === 'working' ? (
          <>
            <ActivityIndicator color={Brand.green700} style={styles.spinner} />
            <Text style={styles.message}>{message}</Text>
          </>
        ) : (
          <>
            <Text style={styles.title}>Link problem</Text>
            <View style={styles.errorCard}>
              <Text style={styles.errorText}>{message}</Text>
            </View>
            <Pressable style={styles.cta} onPress={() => router.replace('/sign-in')}>
              <Text style={styles.ctaText}>Back to sign in</Text>
            </Pressable>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Brand.cream },
  inner: { flex: 1, padding: 28, justifyContent: 'center' },
  mark: {
    width: 72,
    height: 72,
    borderRadius: 22,
    backgroundColor: Brand.green900,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 16,
  },
  spinner: { marginTop: 8 },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: Brand.green900,
    textAlign: 'center',
    marginBottom: 12,
  },
  message: {
    fontSize: 15,
    color: Brand.green700,
    textAlign: 'center',
    marginTop: 12,
  },
  errorCard: {
    backgroundColor: Brand.redSoft,
    borderRadius: 12,
    padding: 12,
    marginTop: 8,
  },
  errorText: { color: Brand.red, fontSize: 13, fontWeight: '500', textAlign: 'center' },
  cta: {
    backgroundColor: Brand.green900,
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 18,
  },
  ctaText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
});
