/**
 * Local persistence helpers.
 *
 * - `fridgecheck/state/v1`    — the pre-auth snapshot; kept as an offline
 *   cache per account (suffixed by user id once signed in) so legacy data
 *   can be offered for one-time import.
 * - `fridgecheck/migrated/v1` — marks that the legacy snapshot was imported.
 *
 * Pure helpers (`emptyState`, `isEmptyState`) are unit-tested; storage
 * wrappers stay thin.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import { emptyState, isEmptyState, type AppState } from '@/lib/app-state';

export const LEGACY_KEY = 'fridgecheck/state/v1';
export const MIGRATED_KEY = 'fridgecheck/migrated/v1';
const CACHE_PREFIX = 'fridgecheck/cache/v1/';
const CONSENT_KEY = 'fridgecheck/ai-consent/v1';

export const cacheKeyFor = (userId: string) => `${CACHE_PREFIX}${userId}`;

export { emptyState, isEmptyState };

export async function readLegacyState(): Promise<Partial<AppState> | null> {
  const raw = await AsyncStorage.getItem(LEGACY_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Partial<AppState>;
  } catch {
    return null;
  }
}

export async function readCache(userId: string): Promise<AppState> {
  const raw = await AsyncStorage.getItem(cacheKeyFor(userId));
  if (!raw) return emptyState();
  try {
    return { ...emptyState(), ...(JSON.parse(raw) as Partial<AppState>) };
  } catch {
    return emptyState();
  }
}

export function writeCache(userId: string, state: AppState): void {
  AsyncStorage.setItem(cacheKeyFor(userId), JSON.stringify(state)).catch(() => {});
}

export async function isMigrationDone(): Promise<boolean> {
  return (await AsyncStorage.getItem(MIGRATED_KEY)) === 'done';
}

export function markMigrationDone(): Promise<void> {
  return AsyncStorage.setItem(MIGRATED_KEY, 'done');
}

export async function legacyStateExists(): Promise<boolean> {
  return !(await isMigrationDone()) && !isEmptyState(await readLegacyState());
}

/** Clears app-owned keys on sign-out so the next account starts clean. */
export async function clearLocalStateForSignOut(): Promise<void> {
  const keys = await AsyncStorage.getAllKeys();
  const ours = keys.filter(
    (k) => k.startsWith('fridgecheck/') && k !== LEGACY_KEY && k !== CONSENT_KEY,
  );
  // The legacy snapshot + AI consent survive sign-out: the snapshot is only
  // consumable through the explicit migration flow, and consent is per-device.
  await AsyncStorage.multiRemove(ours);
}
