/**
 * Sends a Supabase password-reset email. The message links back into the app
 * via the `fridgecheck://reset-password` deep link (see reset-password.tsx).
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
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Brand } from '@/constants/theme';
import { useAuth } from '@/store/AuthContext';

export default function ForgotPasswordScreen() {
  const auth = useAuth();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const submit = async () => {
    if (!email.trim()) {
      setError('Enter your email.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await auth.sendPasswordReset(email.trim());
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send reset email.');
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
            <Ionicons name="key-outline" size={30} color="#FFFFFF" />
          </View>
          <Text style={styles.title}>Reset password</Text>
          <Text style={styles.subtitle}>
            We&apos;ll email you a link to choose a new password.
          </Text>

          {sent ? (
            <View style={styles.noticeCard}>
              <Text style={styles.noticeText}>
                Check your inbox for the reset link — it opens right back into
                the app.
              </Text>
            </View>
          ) : (
            <>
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
              {error && (
                <View style={styles.errorCard}>
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              )}
              <Pressable style={styles.cta} onPress={submit} disabled={busy}>
                {busy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.ctaText}>Send reset link</Text>
                )}
              </Pressable>
            </>
          )}

          <Pressable onPress={() => router.back()}>
            <Text style={styles.link}>Back to sign in</Text>
          </Pressable>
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
  },
  subtitle: {
    fontSize: 15,
    color: '#5F6B63',
    textAlign: 'center',
    marginTop: 4,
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
