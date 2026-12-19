/**
 * Optional local native module wrapping iOS MapKit `MKLocalSearch`.
 *
 * - In an iOS development / production build (`npx expo run:ios` or EAS build),
 *   this calls Apple's built-in MapKit framework at zero external API cost.
 * - In Expo Go, Android, and Web, `requireOptionalNativeModule` returns `null`
 *   so callers gracefully fall back to saved stores, manual entry, and native
 *   Maps app handoff without crashing.
 */

import { Platform } from 'react-native';

export interface NativeMapKitStore {
  name: string;
  address?: string;
  latitude: number;
  longitude: number;
  providerId?: string;
}

interface AppleMapKitSearchNative {
  isAvailable(): boolean;
  searchNearby(
    query: string,
    latitude: number,
    longitude: number,
    radiusMeters: number,
  ): Promise<NativeMapKitStore[]>;
}

let cachedModule: AppleMapKitSearchNative | null | undefined;

function loadNativeModule(): AppleMapKitSearchNative | null {
  if (cachedModule !== undefined) return cachedModule;
  if (Platform.OS !== 'ios') {
    cachedModule = null;
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { requireOptionalNativeModule } = require('expo-modules-core') as {
      requireOptionalNativeModule: <T>(name: string) => T | null;
    };
    cachedModule = requireOptionalNativeModule<AppleMapKitSearchNative>('AppleMapKitSearch');
  } catch {
    cachedModule = null;
  }
  return cachedModule;
}

export function isAppleMapKitSearchAvailable(): boolean {
  const mod = loadNativeModule();
  if (!mod) return false;
  try {
    return Boolean(mod.isAvailable());
  } catch {
    return false;
  }
}

export async function searchAppleMapKitNearby(
  query: string,
  latitude: number,
  longitude: number,
  radiusMeters: number,
): Promise<NativeMapKitStore[]> {
  const mod = loadNativeModule();
  if (!mod) {
    throw new Error('APPLE_MAPKIT_UNAVAILABLE');
  }
  return mod.searchNearby(query, latitude, longitude, radiusMeters);
}
