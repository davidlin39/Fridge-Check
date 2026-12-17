import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError, apiBaseUrl, generateMeal } from '@/lib/api';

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

  it('refuses to fall back to localhost in production', () => {
    vi.stubGlobal('__DEV__', false);
    vi.stubEnv('EXPO_PUBLIC_API_URL', '');
    expect(() => apiBaseUrl()).toThrow(/not configured/);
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
