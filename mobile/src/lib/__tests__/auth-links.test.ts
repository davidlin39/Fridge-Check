import { describe, expect, it, vi } from 'vitest';

import { authCallbackUrl, parseAuthLink, resetPasswordUrl } from '@/lib/auth-links';

vi.mock('expo-linking', () => ({
  createURL: (path: string) => `fridgecheck://${path}`,
}));

describe('deep-link builders', () => {
  it('builds environment-aware targets', () => {
    expect(authCallbackUrl()).toBe('fridgecheck://auth/callback');
    expect(resetPasswordUrl()).toBe('fridgecheck://reset-password');
  });
});

describe('parseAuthLink', () => {
  it('reads a PKCE code from the query', () => {
    const link = parseAuthLink('fridgecheck://auth/callback?code=abc-123');
    expect(link.code).toBe('abc-123');
    expect(link.accessToken).toBeNull();
    expect(link.error).toBeNull();
  });

  it('reads implicit-flow tokens and type from the fragment', () => {
    const link = parseAuthLink(
      'fridgecheck://auth/callback#access_token=tok.a&refresh_token=tok.b&type=signup&expires_in=3600',
    );
    expect(link.accessToken).toBe('tok.a');
    expect(link.refreshToken).toBe('tok.b');
    expect(link.type).toBe('signup');
  });

  it('flags recovery links', () => {
    const link = parseAuthLink(
      'fridgecheck://auth/callback#access_token=x&refresh_token=y&type=recovery',
    );
    expect(link.type).toBe('recovery');
  });

  it('surfaces expired-link errors from the fragment', () => {
    const link = parseAuthLink(
      'fridgecheck://auth/callback#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
    );
    expect(link.error).toBe('Email link is invalid or has expired');
  });

  it('surfaces errors from the query (PKCE-style)', () => {
    const link = parseAuthLink(
      'fridgecheck://reset-password?error=server_error&error_description=bad%20thing',
    );
    expect(link.error).toBe('bad thing');
  });

  it('returns empty fields for a bare route', () => {
    const link = parseAuthLink('fridgecheck://auth/callback');
    expect(link).toEqual({
      code: null,
      accessToken: null,
      refreshToken: null,
      type: null,
      error: null,
    });
  });

  it('handles Expo Go style URLs', () => {
    const link = parseAuthLink('exp://192.168.1.5:8081/--/auth/callback?code=c9');
    expect(link.code).toBe('c9');
  });
});
