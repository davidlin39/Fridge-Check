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

import { MEAL_CATALOG } from '@/domain/meals';
import { normalizeIngredient } from '@/domain/personalization';
import type { Meal } from '@/domain/types';
import { generateMeal, type GenerateMealInput } from '@/lib/api';
import { mapCategory, mapUnit } from '@/lib/recognition-map';
import { getUserId } from '@/lib/supabase';
import { GUEST_USER_ID, isGuestSession } from '@/store/AuthContext';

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

async function activeUserId(): Promise<string | null> {
  return isGuestSession() ? GUEST_USER_ID : getUserId();
}

export async function cachedRecipes(): Promise<Meal[]> {
  const userId = await activeUserId();
  if (!userId) return [];
  try {
    const raw = await AsyncStorage.getItem(cacheKey(userId));
    return raw ? (JSON.parse(raw) as Meal[]) : [];
  } catch {
    return [];
  }
}

async function persistCache(meal: Meal) {
  const userId = await activeUserId();
  if (!userId) return;
  const existing = await cachedRecipes();
  const next = [meal, ...existing.filter((m) => m.id !== meal.id)].slice(0, MAX_CACHED);
  await AsyncStorage.setItem(cacheKey(userId), JSON.stringify(next)).catch(() => {});
}

async function generateDemoMeal(input: GenerateMealInput, key: string): Promise<Meal> {
  await new Promise<void>((r) => setTimeout(r, 650));
  const query = input.request.trim();
  const lower = query.toLowerCase();
  const servings = input.servings ?? 4;
  const matched = MEAL_CATALOG.find(
    (m) =>
      m.name.toLowerCase().includes(lower) ||
      lower.includes(m.name.toLowerCase()) ||
      m.ingredients.some((i) => lower.includes(i.name.toLowerCase())),
  );
  if (matched) {
    return {
      ...matched,
      id: Crypto.randomUUID(),
      servings,
      source: 'generated',
      cacheKey: key,
    };
  }
  const title = query
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
  return {
    id: Crypto.randomUUID(),
    name: title || 'Weeknight Fridge Skillet',
    description: 'Generated in demo mode using common fridge staples.',
    servings,
    prepMinutes: 15,
    cookMinutes: 20,
    source: 'generated',
    cacheKey: key,
    ingredients: [
      { name: 'Olive Oil', category: 'pantry', quantity: 2, unit: 'tbsp' },
      { name: 'Garlic', category: 'produce', quantity: 3, unit: 'count' },
      { name: 'Spinach', category: 'produce', quantity: 1, unit: 'pack' },
      { name: 'Eggs', category: 'dairy', quantity: 4, unit: 'count' },
      { name: 'Parmesan', category: 'dairy', quantity: 0.5, unit: 'cup' },
    ],
    instructions: [
      'Warm olive oil in a large skillet over medium heat and saute minced garlic for 1 minute.',
      'Add main ingredients and spinach, tossing until tender and fragrant.',
      'Season to taste, finish with parmesan, and serve warm.',
    ],
  };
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
    if (isGuestSession()) {
      const demo = await generateDemoMeal(input, key);
      sessionCache.set(key, demo);
      await persistCache(demo);
      return demo;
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
