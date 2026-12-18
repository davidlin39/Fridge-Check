/**
 * Backend client. The API base URL is derived from the Metro host so it works
 * on a physical device running Expo Go on the same network as the dev machine
 * (`exp://192.168.x.x:8081` → `http://192.168.x.x:8000`). Override with the
 * EXPO_PUBLIC_API_URL env var if the backend runs elsewhere.
 *
 * No secrets here — the OpenAI key lives only on the backend. Images are
 * compressed before upload and sent over multipart; nothing is persisted
 * beyond this request.
 */

import Constants from 'expo-constants';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';

import type { DetectedItem } from '@/domain/types';
import { getAccessToken } from '@/lib/supabase';
import {
  mapBackendDetections,
  mapBackendRecipe,
  type BackendDetection,
  type BackendRecipe,
  type ScannedRecipe,
} from '@/lib/recognition-map';

const MAX_UPLOAD_DIM = 1600;
const JPEG_QUALITY = 0.75;
const REQUEST_TIMEOUT_MS = 90_000;

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function apiBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, '');
  if (configured) {
    // Production builds must talk to the deployed backend over HTTPS —
    // never silently downgrade to http or a local address.
    if (!__DEV__ && !configured.startsWith('https://')) {
      throw new ApiError(
        'EXPO_PUBLIC_API_URL must be an https:// URL in production builds.',
      );
    }
    return configured;
  }
  if (!__DEV__) {
    // No silent localhost/mock fallback outside development.
    throw new ApiError('The backend URL is not configured for this build.');
  }
  // Dev only: derive the host from Metro so Expo Go on LAN just works.
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host ?? 'localhost'}:8000`;
}

const isBrowserWeb = (): boolean =>
  typeof document !== 'undefined' && typeof Blob !== 'undefined';

/** Downscales + re-encodes an image as JPEG for upload. */
async function compressForUpload(
  uri: string,
): Promise<{ uri: string; name: string; type: string }> {
  try {
    const result = await manipulateAsync(
      uri,
      [{ resize: { width: MAX_UPLOAD_DIM } }],
      { compress: JPEG_QUALITY, format: SaveFormat.JPEG },
    );
    return { uri: result.uri, name: 'scan.jpg', type: 'image/jpeg' };
  } catch {
    // Fall back to the original image URI if client-side resizing fails
    // (the backend also validates, downscales, and re-encodes to JPEG).
    return { uri, name: 'scan.jpg', type: 'image/jpeg' };
  }
}

async function appendImageToForm(form: FormData, uri: string): Promise<void> {
  const prepared = await compressForUpload(uri);
  if (isBrowserWeb()) {
    const res = await fetch(prepared.uri);
    const blob = await res.blob();
    form.append('images', blob, prepared.name);
  } else {
    form.append('images', prepared as unknown as Blob);
  }
}

/** In-flight request dedupe — a double tap shares one request. */
const inflight = new Map<string, Promise<unknown>>();

function deduped<T>(key: string, run: () => Promise<T>): Promise<T> {
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;
  const p = run().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

async function postImages<T>(path: string, imageUris: string[]): Promise<T> {
  return deduped(`${path}:${imageUris.join(',')}`, () => postImagesRaw<T>(path, imageUris));
}

async function postImagesRaw<T>(path: string, imageUris: string[]): Promise<T> {
  const token = await getAccessToken();
  if (!token) {
    throw new ApiError('You need to be signed in to scan.', 401);
  }

  const form = new FormData();
  try {
    for (const uri of imageUris) {
      await appendImageToForm(form, uri);
    }
  } catch {
    throw new ApiError('Could not prepare the selected image for upload.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${apiBaseUrl()}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
      signal: controller.signal,
    });
  } catch (err) {
    throw new ApiError(
      err instanceof Error && err.name === 'AbortError'
        ? 'The recognition request timed out.'
        : 'Could not reach the Fridge Check backend — is it running on this network?',
    );
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body.detail) detail = body.detail;
    } catch {
      // non-JSON error body — keep the generic message
    }
    throw new ApiError(detail, res.status);
  }
  return res.json() as Promise<T>;
}

/** Fridge/pantry photos → detected grocery items. */
export async function scanFridge(imageUris: string[]): Promise<DetectedItem[]> {
  const json = await postImages<{ detections?: BackendDetection[] }>(
    '/api/scan/fridge',
    imageUris,
  );
  return mapBackendDetections(json.detections ?? []);
}

/** Recipe screenshot → structured recipe. */
export async function scanRecipe(imageUris: string[]): Promise<ScannedRecipe> {
  const json = await postImages<BackendRecipe>('/api/scan/recipe', imageUris);
  return mapBackendRecipe(json);
}

// ---------- AI recipe generation ----------

export interface GenerateMealInput {
  request: string;
  servings?: number;
  dietary?: string[];
  exclude?: string[];
  maxMinutes?: number;
}

export interface GeneratedRecipePayload {
  name: string;
  description?: string;
  servings: number;
  prep_minutes: number;
  cook_minutes: number;
  ingredients: {
    name: string;
    quantity: number | null;
    unit: string | null;
    category: string;
    optional: boolean;
  }[];
  instructions: string[];
}

/** Dish request → generated recipe. JSON body, no images. */
export async function generateMeal(input: GenerateMealInput): Promise<GeneratedRecipePayload> {
  return deduped(`/api/meals/generate:${JSON.stringify(input)}`, () =>
    generateMealRaw(input),
  );
}

async function generateMealRaw(input: GenerateMealInput): Promise<GeneratedRecipePayload> {
  const token = await getAccessToken();
  if (!token) {
    throw new ApiError('You need to be signed in to generate recipes.', 401);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${apiBaseUrl()}/api/meals/generate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        request: input.request,
        servings: input.servings ?? 4,
        dietary: input.dietary ?? [],
        exclude: input.exclude ?? [],
        max_minutes: input.maxMinutes ?? null,
      }),
      signal: controller.signal,
    });
  } catch (err) {
    throw new ApiError(
      err instanceof Error && err.name === 'AbortError'
        ? 'Recipe generation timed out.'
        : 'Could not reach the Fridge Check backend — is it running on this network?',
    );
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body.detail) detail = body.detail;
    } catch {
      // non-JSON error body
    }
    throw new ApiError(detail, res.status);
  }
  return res.json() as Promise<GeneratedRecipePayload>;
}
