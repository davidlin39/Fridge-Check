/**
 * Completes the password-reset flow. Supabase's recovery email deep-links
 * here as `fridgecheck://reset-password` carrying either implicit-flow
 * tokens in the URL fragment or a PKCE `code` param — handle both.
 */

import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useURL } from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Brand } from '@/constants/theme';
import { parseAuthLink } from '@/lib/auth-links';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/AuthContext';

export default function ResetPasswordScreen() {
  const auth = useAuth();
  const params = useLocalSearchParams<{ code?: string; error?: string }>();
  const url = useURL();
  const [ready, setReady] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // A newer deep link can arrive while mounted — drop stale errors.
        if (!cancelled) setLinkError(null);
        const link = url ? parseAuthLink(url) : null;
        const code = params.code ?? link?.code ?? null;

        if (link?.error || params.error) {
          if (!cancelled) {
            setLinkError('This reset link is invalid or expired — request a new one.');
          }
          return;
        }
        // PKCE flow: ?code= arrives as a normal route param.
        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw new Error(error.message);
          if (!cancelled) setReady(true);
          return;
        }
        // Implicit flow: tokens ride in the URL fragment.
        if (link?.accessToken && link?.refreshToken) {
          const { error } = await supabase.auth.setSession({
            access_token: link.accessToken,
            refresh_token: link.refreshToken,
          });
          if (error) throw new Error(error.message);
          if (!cancelled) setReady(true);
          return;
        }
        // Already signed in (e.g. user navigated here manually).
        const { data } = await supabase.auth.getSession();
        if (data.session) {
          if (!cancelled) setReady(true);
          return;
        }
        if (!cancelled) {
          setLinkError('This reset link is invalid or expired — request a new one.');
        }
      } catch (err) {
        if (!cancelled) {
          setLinkError(err instanceof Error ? err.message : 'Could not open reset link.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [params.code, params.error, url]);

  const submit = async () => {
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await auth.updatePassword(password);
      setDone(true);
      setTimeout(() => router.replace('/'), 1200);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.inner}>
          <View style={styles.mark}>
            <Ionicons name="lock-closed-outline" size={30} color="#FFFFFF" />
          </View>
          <Text style={styles.title}>New password</Text>

          {linkError ? (
            <>
              <View style={styles.errorCard}>
                <Text style={styles.errorText}>{linkError}</Text>
              </View>
              <Pressable onPress={() => router.replace('/forgot-password')}>
                <Text style={styles.link}>Request a new link</Text>
              </Pressable>
            </>
          ) : !ready ? (
            <ActivityIndicator color={Brand.green700} style={{ marginTop: 24 }} />
          ) : done ? (
            <View style={styles.noticeCard}>
              <Text style={styles.noticeText}>Password updated — welcome back.</Text>
            </View>
          ) : (
            <>
              <TextInput
                style={styles.input}
                placeholder="New password (6+ characters)"
                placeholderTextColor={Brand.green300}
                secureTextEntry
                value={password}
                onChangeText={setPassword}
              />
              <TextInput
                style={styles.input}
                placeholder="Confirm new password"
                placeholderTextColor={Brand.green300}
                secureTextEntry
                value={confirm}
                onChangeText={setConfirm}
              />
              {error && (
                <View style={styles.errorCard}>
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              )}
              <Pressable style={styles.cta} onPress={submit} disabled={busy}>
                {busy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.ctaText}>Update password</Text>
                )}
              </Pressable>
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Brand.cream },
  flex: { flex: 1 },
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
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: Brand.green900,
    textAlign: 'center',
    marginBottom: 28,
  },
  input: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E4EAE3',
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: '#1C2520',
    marginBottom: 12,
  },
  cta: {
    backgroundColor: Brand.green900,
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 6,
  },
  ctaText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  link: {
    color: Brand.green700,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 18,
  },
  errorCard: {
    backgroundColor: Brand.redSoft,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  errorText: { color: Brand.red, fontSize: 13, fontWeight: '500' },
  noticeCard: {
    backgroundColor: Brand.green100,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  noticeText: { color: Brand.green900, fontSize: 13, fontWeight: '500' },
});
