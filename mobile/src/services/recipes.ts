/**
 * AI recipe generation service — wraps `POST /api/meals/generate` with a
 * persistent cache so repeat requests never re-hit the model.
 *
 * Generated recipes are cached per-account in AsyncStorage
 * (`fridgecheck/recipes/v1/<userId>`) keyed by normalized request +
 * servings + dietary tags, and double as the offline "recently generated"
 * list. Catalog meals (data in the bundle) remain the fully offline
 * fallback when the backend is unreachable.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';

import { normalizeIngredient } from '@/domain/personalization';
import type { Meal } from '@/domain/types';
import { generateMeal, type GenerateMealInput } from '@/lib/api';
import { mapCategory, mapUnit } from '@/lib/recognition-map';
import { getUserId } from '@/lib/supabase';

const CACHE_VERSION = 'fridgecheck/recipes/v1';
const MAX_CACHED = 40;

function cacheKey(userId: string) {
  return `${CACHE_VERSION}/${userId}`;
}

function requestKey(input: GenerateMealInput): string {
  const tags = [...(input.dietary ?? [])].sort().join(',');
  return [
    normalizeIngredient(input.request),
    input.servings ?? 4,
    tags,
    input.maxMinutes ?? '',
  ].join('|');
}

export async function cachedRecipes(): Promise<Meal[]> {
  const userId = await getUserId();
  if (!userId) return [];
  try {
    const raw = await AsyncStorage.getItem(cacheKey(userId));
    return raw ? (JSON.parse(raw) as Meal[]) : [];
  } catch {
    return [];
  }
}

async function persistCache(meal: Meal) {
  const userId = await getUserId();
  if (!userId) return;
  const existing = await cachedRecipes();
  const next = [meal, ...existing.filter((m) => m.id !== meal.id)].slice(0, MAX_CACHED);
  await AsyncStorage.setItem(cacheKey(userId), JSON.stringify(next)).catch(() => {});
}

/** In-flight dedupe + session cache so identical taps don't refire. */
const sessionCache = new Map<string, Meal>();
const inflight = new Map<string, Promise<Meal>>();

/**
 * Generates a recipe for a dish/natural-language request. Checks the
 * session map → AsyncStorage cache → backend. Throws ApiError on failure.
 */
export async function generateRecipe(input: GenerateMealInput): Promise<Meal> {
  const key = requestKey(input);
  const hit = sessionCache.get(key);
  if (hit) return hit;

  const pending = inflight.get(key);
  if (pending) return pending;

  const task = (async () => {
    const stored = (await cachedRecipes()).find(
      (m) => m.cacheKey === key,
    );
    if (stored) {
      sessionCache.set(key, stored);
      return stored;
    }
    const payload = await generateMeal(input);
    const meal: Meal = {
      id: Crypto.randomUUID(),
      name: payload.name,
      description: payload.description,
      servings: payload.servings,
      prepMinutes: payload.prep_minutes,
      cookMinutes: payload.cook_minutes,
      source: 'generated',
      cacheKey: key,
      ingredients: payload.ingredients.map((i) => ({
        name: i.name,
        category: mapCategory(i.category),
        quantity: i.quantity ?? 0,
        unit: mapUnit(i.unit),
        optional: i.optional,
        uncertain: i.quantity === null,
      })),
      instructions: payload.instructions,
    };
    sessionCache.set(key, meal);
    await persistCache(meal);
    return meal;
  })();

  inflight.set(key, task);
  try {
    return await task;
  } finally {
    inflight.delete(key);
  }
}
