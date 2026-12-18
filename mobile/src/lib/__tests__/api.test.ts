import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError, apiBaseUrl, generateMeal, scanFridge, scanRecipe } from '@/lib/api';

vi.mock('expo-constants', () => ({
  default: { expoConfig: { hostUri: '192.168.1.5:8081' } },
}));
vi.mock('expo-image-manipulator', () => ({
  manipulateAsync: vi.fn(async (uri: string) => ({ uri })),
  SaveFormat: { JPEG: 'jpeg' },
}));
vi.mock('@/lib/supabase', () => ({
  getAccessToken: vi.fn(async () => 'test-token'),
}));

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

beforeEach(() => {
  vi.stubGlobal('__DEV__', true);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('apiBaseUrl', () => {
  it('uses EXPO_PUBLIC_API_URL when set', () => {
    vi.stubEnv('EXPO_PUBLIC_API_URL', 'https://api.example.com');
    expect(apiBaseUrl()).toBe('https://api.example.com');
  });

  it('falls back to the Metro host in development', () => {
    vi.stubEnv('EXPO_PUBLIC_API_URL', '');
    expect(apiBaseUrl()).toBe('http://192.168.1.5:8000');
  });

  it('allows http in development', () => {
    vi.stubEnv('EXPO_PUBLIC_API_URL', 'http://localhost:8000');
    expect(apiBaseUrl()).toBe('http://localhost:8000');
  });

  it('requires https for a configured URL in production', () => {
    vi.stubGlobal('__DEV__', false);
    vi.stubEnv('EXPO_PUBLIC_API_URL', 'http://localhost:8000');
    expect(() => apiBaseUrl()).toThrow(ApiError);
    expect(() => apiBaseUrl()).toThrow(/https/);
  });

  it('accepts https in production', () => {
    vi.stubGlobal('__DEV__', false);
    vi.stubEnv('EXPO_PUBLIC_API_URL', 'https://fridge-check-api.onrender.com');
    expect(apiBaseUrl()).toBe('https://fridge-check-api.onrender.com');
  });

  it('strips trailing slashes from EXPO_PUBLIC_API_URL', () => {
    vi.stubGlobal('__DEV__', false);
    vi.stubEnv('EXPO_PUBLIC_API_URL', 'https://fridge-check-api.onrender.com///');
    expect(apiBaseUrl()).toBe('https://fridge-check-api.onrender.com');
  });

  it('refuses to fall back to localhost in production', () => {
    vi.stubGlobal('__DEV__', false);
    vi.stubEnv('EXPO_PUBLIC_API_URL', '');
    expect(() => apiBaseUrl()).toThrow(/not configured/);
  });
});

describe('image scans (multipart upload)', () => {
  beforeEach(() => {
    vi.stubEnv('EXPO_PUBLIC_API_URL', 'https://api.example.com/');
  });

  it('uploads a real Blob on web browsers instead of [object Object]', async () => {
    vi.stubGlobal('document', {});
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('blob:')) {
        return new Response(new Blob(['jpeg-bytes'], { type: 'image/jpeg' }), { status: 200 });
      }
      expect(url).toBe('https://api.example.com/api/scan/fridge');
      const form = init?.body as FormData;
      const entry = form.get('images');
      expect(entry).toBeInstanceOf(Blob);
      return jsonResponse({ detections: [{ name: 'Milk', category: 'dairy', quantity: 1, unit: 'bottle', confidence: 0.9 }] });
    });
    vi.stubGlobal('fetch', fetchMock);

    const items = await scanFridge(['blob:https://app.example.com/img-1']);
    expect(items).toHaveLength(1);
    expect(items[0].name).toBe('Milk');
  });

  it('sends recipe scan to normalized URL without double slash', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe('https://api.example.com/api/scan/recipe');
      return jsonResponse({
        name: 'Pasta',
        servings: 2,
        ingredients: [],
        instructions: [],
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await scanRecipe(['file:///tmp/recipe.jpg']);
    expect(result.meal.name).toBe('Pasta');
  });
});

describe('request dedupe (double-tap protection)', () => {
  beforeEach(() => {
    vi.stubEnv('EXPO_PUBLIC_API_URL', 'https://api.example.com');
  });

  it('concurrent identical requests share one fetch', async () => {
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls++;
        await new Promise((r) => setTimeout(r, 10));
        return jsonResponse({ name: 'Soup', servings: 4, ingredients: [], instructions: [] });
      }),
    );
    const input = { request: 'soup' };
    const [a, b] = await Promise.all([generateMeal(input), generateMeal(input)]);
    expect(calls).toBe(1);
    expect(a).toEqual(b);
  });

  it('different requests are not deduped', async () => {
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls++;
        return jsonResponse({ name: 'x', servings: 1, ingredients: [], instructions: [] });
      }),
    );
    await Promise.all([generateMeal({ request: 'soup' }), generateMeal({ request: 'salad' })]);
    expect(calls).toBe(2);
  });

  it('surfaces backend error detail', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ detail: 'Daily AI limit reached' }, 429)),
    );
    await expect(generateMeal({ request: 'x' })).rejects.toMatchObject({
      status: 429,
      message: 'Daily AI limit reached',
    });
  });

  it('maps aborts to a timeout message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const err = new Error('aborted');
        err.name = 'AbortError';
        throw err;
      }),
    );
    await expect(generateMeal({ request: 'x' })).rejects.toThrow(/timed out/);
  });
});
