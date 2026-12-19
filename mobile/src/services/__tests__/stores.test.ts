import { describe, expect, it, vi } from 'vitest';

import {
  requestCurrentLocation,
  searchNearbyGroceryStores,
  type LocationAdapter,
  type StoreSearchAdapter,
} from '@/services/stores';

vi.mock('react-native', () => ({
  Linking: {
    canOpenURL: vi.fn(async () => true),
    openURL: vi.fn(async () => true),
  },
  Platform: { OS: 'ios' },
}));

vi.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  requestForegroundPermissionsAsync: vi.fn(),
  hasServicesEnabledAsync: vi.fn(),
  getCurrentPositionAsync: vi.fn(),
}));

vi.mock('../../../modules/apple-mapkit-search', () => ({
  isAppleMapKitSearchAvailable: vi.fn(() => false),
  searchAppleMapKitNearby: vi.fn(async () => []),
}));

const ORIGIN = { latitude: 42.4534, longitude: -76.4735 };

describe('requestCurrentLocation', () => {
  it('handles foreground permission denial gracefully', async () => {
    const adapter: LocationAdapter = {
      requestForegroundPermissionsAsync: async () => ({ status: 'denied' }),
      hasServicesEnabledAsync: async () => true,
      getCurrentPositionAsync: async () => ({ coords: ORIGIN }),
    };

    const res = await requestCurrentLocation(adapter);
    expect(res.status).toBe('denied');
    if (res.status === 'denied') {
      expect(res.message).toMatch(/permission was denied/i);
    }
  });

  it('handles disabled/missing GPS location services gracefully', async () => {
    const adapter: LocationAdapter = {
      requestForegroundPermissionsAsync: async () => ({ status: 'granted' }),
      hasServicesEnabledAsync: async () => false,
      getCurrentPositionAsync: async () => ({ coords: ORIGIN }),
    };

    const res = await requestCurrentLocation(adapter);
    expect(res.status).toBe('services-disabled');
    if (res.status === 'services-disabled') {
      expect(res.message).toMatch(/location services \(gps\) are turned off/i);
    }
  });

  it('handles missing GPS fix / thrown error gracefully', async () => {
    const adapter: LocationAdapter = {
      requestForegroundPermissionsAsync: async () => ({ status: 'granted' }),
      hasServicesEnabledAsync: async () => true,
      getCurrentPositionAsync: async () => {
        throw new Error('GPS signal unavailable');
      },
    };

    const res = await requestCurrentLocation(adapter);
    expect(res.status).toBe('unavailable');
    if (res.status === 'unavailable') {
      expect(res.message).toMatch(/current location is unavailable/i);
    }
  });

  it('returns foreground coordinates when permission and GPS succeed', async () => {
    const adapter: LocationAdapter = {
      requestForegroundPermissionsAsync: async () => ({ status: 'granted' }),
      hasServicesEnabledAsync: async () => true,
      getCurrentPositionAsync: async () => ({ coords: ORIGIN }),
    };

    const res = await requestCurrentLocation(adapter);
    expect(res).toEqual({ status: 'ok', coords: ORIGIN });
  });
});

describe('searchNearbyGroceryStores', () => {
  it('returns offline outcome immediately when device is offline', async () => {
    const searchFn = vi.fn();
    const adapter: StoreSearchAdapter = {
      isOnline: () => false,
      isNativeSearchAvailable: () => true,
      searchNative: searchFn,
    };

    const res = await searchNearbyGroceryStores(
      { origin: ORIGIN, radiusMiles: 5 },
      adapter,
    );

    expect(res.status).toBe('offline');
    expect(searchFn).not.toHaveBeenCalled();
  });

  it('returns offline outcome when native search throws a network error', async () => {
    const adapter: StoreSearchAdapter = {
      isOnline: () => true,
      isNativeSearchAvailable: () => true,
      searchNative: async () => {
        throw new Error('The Internet connection appears to be offline.');
      },
    };

    const res = await searchNearbyGroceryStores(
      { origin: ORIGIN, radiusMiles: 5 },
      adapter,
    );

    expect(res.status).toBe('offline');
  });

  it('returns provider-unavailable gracefully in Expo Go or unsupported platforms', async () => {
    const adapter: StoreSearchAdapter = {
      isOnline: () => true,
      isNativeSearchAvailable: () => false,
      searchNative: async () => [],
    };

    const res = await searchNearbyGroceryStores(
      { origin: ORIGIN, radiusMiles: 5 },
      adapter,
    );

    expect(res.status).toBe('provider-unavailable');
    if (res.status === 'provider-unavailable') {
      expect(res.message).toMatch(/development build|add a store manually/i);
    }
  });

  it('returns empty outcome when no grocery stores are within the selected radius', async () => {
    const adapter: StoreSearchAdapter = {
      isOnline: () => true,
      isNativeSearchAvailable: () => true,
      searchNative: async () => [
        {
          name: 'Distant Supermarket',
          latitude: ORIGIN.latitude + 0.5, // ~34 miles away
          longitude: ORIGIN.longitude,
          providerId: 'mk:far',
        },
      ],
    };

    const res = await searchNearbyGroceryStores(
      { origin: ORIGIN, radiusMiles: 5 },
      adapter,
    );

    expect(res.status).toBe('empty');
  });

  it('returns deduplicated, Haversine-sorted stores when MapKit succeeds', async () => {
    const adapter: StoreSearchAdapter = {
      isOnline: () => true,
      isNativeSearchAvailable: () => true,
      searchNative: async () => [
        {
          name: 'Wegmans',
          address: '500 S Meadow St',
          latitude: ORIGIN.latitude + 0.03,
          longitude: ORIGIN.longitude,
          providerId: 'mk:weg',
        },
        {
          name: 'GreenStar Co-op',
          address: '770 Cascadilla St',
          latitude: ORIGIN.latitude + 0.01,
          longitude: ORIGIN.longitude,
          providerId: 'mk:gs',
        },
        {
          name: 'GreenStar Co-op',
          address: '770 Cascadilla St',
          latitude: ORIGIN.latitude + 0.01,
          longitude: ORIGIN.longitude,
          providerId: 'mk:gs',
        },
      ],
    };

    const res = await searchNearbyGroceryStores(
      { origin: ORIGIN, radiusMiles: 5 },
      adapter,
    );

    expect(res.status).toBe('ok');
    if (res.status === 'ok') {
      expect(res.stores).toHaveLength(2);
      expect(res.stores[0].name).toBe('GreenStar Co-op');
      expect(res.stores[0].provider).toBe('apple-mapkit');
      expect(res.stores[0].providerId).toBe('mk:gs');
      expect(res.stores[1].name).toBe('Wegmans');
      expect(res.stores[0].distanceMiles!).toBeLessThan(res.stores[1].distanceMiles!);
    }
  });
});
