import {
  DarkTheme,
  DefaultTheme,
  Stack,
  ThemeProvider,
  useRouter,
  useSegments,
} from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { AppProvider } from '@/store/AppContext';
import { AuthProvider, useAuth } from '@/store/AuthContext';

/** Redirects between the auth stack and the app when the session changes. */
function useProtectedRoute() {
  const { session, isGuest, loading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    const authenticated = Boolean(session) || isGuest;
    // `(auth)` holds the sign-in stack; `auth/callback` is the deep-link
    // landing route and must not be redirected mid-processing.
    const inAuthGroup = segments[0] === '(auth)' || segments[0] === 'auth';
    if (!authenticated && !inAuthGroup) {
      router.replace('/sign-in');
    } else if (
      authenticated &&
      inAuthGroup &&
      (segments as string[])[1] !== 'reset-password'
    ) {
      router.replace('/');
    }
  }, [session, isGuest, loading, segments, router]);
}

function RootNavigator() {
  const colorScheme = useColorScheme();
  useProtectedRoute();
  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="settings"
          options={{ presentation: 'modal', headerShown: false }}
        />
        <Stack.Screen
          name="essentials"
          options={{ presentation: 'modal', headerShown: false }}
        />
        <Stack.Screen
          name="planner"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="insights"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="nearby-stores"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="scan-receipt"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="dev-simulator"
          options={{ headerShown: false }}
        />
      </Stack>
    </ThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <AuthProvider>
        <AppProvider>
          <RootNavigator />
        </AppProvider>
      </AuthProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
