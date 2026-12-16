/**
 * Recently-viewed recipes — a small per-account AsyncStorage list of the
 * last recipes the user opened, shown under My Recipes.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Meal } from '@/domain/types';
import { getUserId } from '@/lib/supabase';

const KEY = 'fridgecheck/recents/v1';
const MAX = 8;

export async function recentRecipes(): Promise<Meal[]> {
  const userId = await getUserId();
  if (!userId) return [];
  try {
    const raw = await AsyncStorage.getItem(`${KEY}/${userId}`);
    return raw ? (JSON.parse(raw) as Meal[]) : [];
  } catch {
    return [];
  }
}

export async function recordView(meal: Meal) {
  const userId = await getUserId();
  if (!userId) return;
  const existing = await recentRecipes();
  const next = [meal, ...existing.filter((m) => m.name !== meal.name)].slice(0, MAX);
  await AsyncStorage.setItem(`${KEY}/${userId}`, JSON.stringify(next)).catch(() => {});
}
