/**
 * Sign in / create account. Email+password only (no social login yet).
 */

import React, { useState } from 'react';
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
import { Link } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Brand } from '@/constants/theme';
import { useAuth } from '@/store/AuthContext';

export default function SignInScreen() {
  const auth = useAuth();
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const submit = async () => {
    if (!auth.configured) {
      setError(
        'Account sign-in is not configured on this deployment (missing EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY). Tap "Try interactive demo" below to explore without an account.',
      );
      return;
    }
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (mode === 'sign-in') {
        await auth.signIn(email.trim(), password);
      } else {
        const result = await auth.signUp(email.trim(), password);
        if (result === 'confirm-email') {
          setNotice('Check your inbox — confirm your email to finish signing up.');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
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
            <Ionicons name="leaf" size={34} color="#FFFFFF" />
          </View>
          <Text style={styles.title}>Fridge Check</Text>
          <Text style={styles.subtitle}>
            {mode === 'sign-in' ? 'Welcome back.' : 'Create your account.'}
          </Text>

          {!auth.configured && Platform.OS !== 'web' && (
            <View style={styles.errorCard}>
              <Text style={styles.errorText}>
                Supabase is not configured — set EXPO_PUBLIC_SUPABASE_URL and
                EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY.
              </Text>
            </View>
          )}

          <View style={styles.toggle}>
            {(['sign-in', 'sign-up'] as const).map((m) => (
              <Pressable
                key={m}
                style={[styles.toggleOption, mode === m && styles.toggleActive]}
                onPress={() => {
                  setMode(m);
                  setError(null);
                  setNotice(null);
                }}>
                <Text style={[styles.toggleText, mode === m && styles.toggleTextActive]}>
                  {m === 'sign-in' ? 'Sign in' : 'Sign up'}
                </Text>
              </Pressable>
            ))}
          </View>

          <TextInput
            style={styles.input}
            placeholder="Email"
            placeholderTextColor={Brand.green300}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
          />
          <TextInput
            style={styles.input}
            placeholder={mode === 'sign-up' ? 'Password (6+ characters)' : 'Password'}
            placeholderTextColor={Brand.green300}
            secureTextEntry
            value={password}
            onChangeText={setPassword}
          />

          {error && (
            <View style={styles.errorCard}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}
          {notice && (
            <View style={styles.noticeCard}>
              <Text style={styles.noticeText}>{notice}</Text>
            </View>
          )}

          <Pressable
            style={[styles.cta, busy && styles.ctaBusy]}
            onPress={submit}
            disabled={busy || !auth.configured}>
            {busy ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.ctaText}>
                {mode === 'sign-in' ? 'Sign in' : 'Create account'}
              </Text>
            )}
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => auth.enterGuestMode()}
            style={({ pressed }) => [styles.demoCta, pressed && { opacity: 0.85 }]}>
            <Ionicons name="sparkles-outline" size={18} color={Brand.green900} />
            <Text style={styles.demoCtaText}>Try interactive demo</Text>
          </Pressable>
          <Text style={styles.demoHint}>
            Explore a stocked fridge, AI scan demo, and meal planner with no account.
          </Text>

          <Link href="/forgot-password" style={styles.link}>
            Forgot your password?
          </Link>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Brand.cream },
  flex: { flex: 1 },
  inner: {
    flex: 1,
    padding: 28,
    justifyContent: 'center',
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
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
  },
  subtitle: {
    fontSize: 15,
    color: '#5F6B63',
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 28,
  },
  toggle: {
    flexDirection: 'row',
    backgroundColor: Brand.green100,
    borderRadius: 12,
    padding: 4,
    marginBottom: 16,
  },
  toggleOption: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 9,
    alignItems: 'center',
  },
  toggleActive: { backgroundColor: '#FFFFFF' },
  toggleText: { fontSize: 14, fontWeight: '600', color: Brand.green700 },
  toggleTextActive: { color: Brand.green900 },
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
  ctaBusy: { opacity: 0.7 },
  ctaText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  demoCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Brand.green100,
    borderRadius: 14,
    paddingVertical: 14,
    marginTop: 12,
  },
  demoCtaText: { color: Brand.green900, fontSize: 15, fontWeight: '700' },
  demoHint: {
    fontSize: 12,
    color: '#5F6B63',
    textAlign: 'center',
    marginTop: 8,
  },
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
