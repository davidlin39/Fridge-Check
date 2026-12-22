/**
 * Location and nearby grocery store discovery services.
 *
 * Cost & privacy guarantees:
 * - Zero paid APIs, zero external billing accounts, zero scraping.
 * - Foreground-only location via `expo-location`, requested ONLY when the user
 *   explicitly taps "Current location" / "Find nearby stores".
 * - Never requests background location or persists location history.
 * - On iOS development/production builds, searches via the local Apple MapKit
 *   native module (`MKLocalSearch`).
 * - On Expo Go, Android, Web, or offline, degrades gracefully so users can
 *   always search saved stores, add/select manual stores, or open their
 *   installed Maps app.
 */

import * as Location from 'expo-location';
import { Linking, Platform } from 'react-native';

import {
  buildDirectionsUrl,
  buildMapsSearchUrl,
  findBestMatchingStore,
  milesToMeters,
  processDiscoveredStores,
} from '@/domain/stores';
import type { Coordinates, DiscoveredStore, StoreDistanceMiles } from '@/domain/types';
import {
  isAppleMapKitSearchAvailable,
  searchAppleMapKitNearby,
  type NativeMapKitStore,
} from '../../modules/apple-mapkit-search';

export type LocationOutcome =
  | { status: 'ok'; coords: Coordinates }
  | { status: 'denied'; message: string }
  | { status: 'services-disabled'; message: string }
  | { status: 'unavailable'; message: string };

export interface LocationAdapter {
  requestForegroundPermissionsAsync: () => Promise<{ status: string }>;
  hasServicesEnabledAsync: () => Promise<boolean>;
  getCurrentPositionAsync: () => Promise<{ coords: Coordinates }>;
}

const defaultLocationAdapter: LocationAdapter = {
  requestForegroundPermissionsAsync: () => Location.requestForegroundPermissionsAsync(),
  hasServicesEnabledAsync: () => Location.hasServicesEnabledAsync(),
  getCurrentPositionAsync: () =>
    Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    }),
};

export interface WebGeolocationLike {
  getCurrentPosition: (
    success: (pos: { coords: { latitude: number; longitude: number } }) => void,
    error?: (err: { code: number; message?: string }) => void,
    options?: { enableHighAccuracy?: boolean; timeout?: number; maximumAge?: number },
  ) => void;
}

/**
 * Browser-native single-call geolocation for Web.
 *
 * Bypasses `expo-location`'s web wrapper, which calls `navigator.permissions.query`
 * (unsupported on some WebKit/Safari versions), issues `getCurrentPosition` twice,
 * and omits a timeout (causing macOS browsers to hang or fail with POSITION_UNAVAILABLE).
 */
export async function requestWebCurrentLocation(
  geo?: WebGeolocationLike | null,
  options?: { isSecureContext?: boolean; timeoutMs?: number },
): Promise<LocationOutcome> {
  const isSecure =
    options?.isSecureContext ??
    (typeof window !== 'undefined' && typeof window.isSecureContext === 'boolean'
      ? window.isSecureContext
      : true);

  if (!isSecure) {
    return {
      status: 'unavailable',
      message:
        'Browser location requires an HTTPS connection. You can still search saved stores or add a store manually.',
    };
  }

  const geolocation =
    geo !== undefined
      ? geo
      : typeof navigator !== 'undefined' && 'geolocation' in navigator
        ? navigator.geolocation
        : null;

  if (!geolocation) {
    return {
      status: 'services-disabled',
      message:
        'Location is not supported by this browser. You can still add a store manually.',
    };
  }

  const timeoutMs = options?.timeoutMs ?? 12_000;

  return new Promise<LocationOutcome>((resolve) => {
    let settled = false;
    const finish = (outcome: LocationOutcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(guardTimer);
      resolve(outcome);
    };

    // Guard against browsers that neither invoke success nor error when a prompt is dismissed.
    // Give generous headroom beyond timeoutMs so permission-prompt time does not trigger a false timeout.
    const guardTimer = setTimeout(() => {
      finish({
        status: 'unavailable',
        message:
          'Location request timed out. Check your browser location prompt and macOS Location Services, or add a store manually.',
      });
    }, Math.max(timeoutMs + 1_500, 60_000));

    try {
      geolocation.getCurrentPosition(
        (position) => {
          const { latitude, longitude } = position.coords;
          if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
            finish({
              status: 'unavailable',
              message:
                'Could not read valid coordinates right now. Try again or enter a store manually.',
            });
            return;
          }
          finish({ status: 'ok', coords: { latitude, longitude } });
        },
        (err) => {
          // Standard W3C GeolocationPositionError codes: 1 = PERMISSION_DENIED, 2 = POSITION_UNAVAILABLE, 3 = TIMEOUT
          if (err.code === 1) {
            finish({
              status: 'denied',
              message:
                'Location permission was denied. Allow location for this site in your browser (and in macOS System Settings → Privacy & Security → Location Services), or add a store manually.',
            });
            return;
          }
          if (err.code === 3) {
            finish({
              status: 'unavailable',
              message:
                'Location request timed out. Try again or add a store manually.',
            });
            return;
          }
          finish({
            status: 'unavailable',
            message:
              'Your browser could not determine your location. On macOS, check System Settings → Privacy & Security → Location Services for your browser, or add a store manually.',
          });
        },
        {
          enableHighAccuracy: false,
          timeout: timeoutMs,
          maximumAge: 60_000,
        },
      );
    } catch {
      finish({
        status: 'unavailable',
        message:
          'Current location is unavailable in this browser. You can add a store manually instead.',
      });
    }
  });
}

/**
 * Explicitly requests foreground location permission and reads the current GPS fix once.
 * Never requests background location and never persists location history.
 */
export async function requestCurrentLocation(
  adapter?: LocationAdapter,
): Promise<LocationOutcome> {
  if (!adapter && Platform.OS === 'web') {
    return requestWebCurrentLocation();
  }
  const activeAdapter = adapter ?? defaultLocationAdapter;
  try {
    const perm = await activeAdapter.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') {
      return {
        status: 'denied',
        message:
          'Location permission was denied. You can still search saved stores or add a store manually.',
      };
    }

    const enabled = await activeAdapter.hasServicesEnabledAsync();
    if (!enabled) {
      return {
        status: 'services-disabled',
        message:
          'Location services (GPS) are turned off on this device. Enable GPS or add a store manually.',
      };
    }

    const position = await activeAdapter.getCurrentPositionAsync();
    const { latitude, longitude } = position.coords;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return {
        status: 'unavailable',
        message: 'Could not read a valid GPS signal right now. Try again or enter a store manually.',
      };
    }

    return { status: 'ok', coords: { latitude, longitude } };
  } catch {
    return {
      status: 'unavailable',
      message: 'Current location is unavailable on this device. You can add a store manually instead.',
    };
  }
}

export type StoreSearchOutcome =
  | { status: 'ok'; stores: DiscoveredStore[] }
  | { status: 'empty'; stores: []; message: string }
  | { status: 'offline'; stores: []; message: string }
  | { status: 'provider-unavailable'; stores: []; message: string }
  | { status: 'error'; stores: []; message: string };

export interface StoreSearchAdapter {
  isOnline: () => boolean;
  isNativeSearchAvailable: () => boolean;
  searchNative: (
    query: string,
    latitude: number,
    longitude: number,
    radiusMeters: number,
  ) => Promise<NativeMapKitStore[]>;
}

const defaultSearchAdapter: StoreSearchAdapter = {
  isOnline: () => {
    if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
      return navigator.onLine;
    }
    return true;
  },
  isNativeSearchAvailable: () => isAppleMapKitSearchAvailable(),
  searchNative: (q, lat, lon, r) => searchAppleMapKitNearby(q, lat, lon, r),
};

function isLikelyOfflineError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes('offline') ||
    msg.includes('network') ||
    msg.includes('internet') ||
    msg.includes('timed out') ||
    msg.includes('nsurlerrordomain')
  );
}

/**
 * Searches for nearby supermarkets and grocery stores within `radiusMiles` of `origin`.
 * Computes straight-line distances locally with Haversine and deduplicates results.
 */
export async function searchNearbyGroceryStores(
  params: {
    origin: Coordinates;
    radiusMiles: StoreDistanceMiles;
    query?: string;
  },
  adapter: StoreSearchAdapter = defaultSearchAdapter,
): Promise<StoreSearchOutcome> {
  if (!adapter.isOnline()) {
    return {
      status: 'offline',
      stores: [],
      message: 'You appear to be offline. Saved stores and manual entry still work without internet.',
    };
  }

  if (!adapter.isNativeSearchAvailable()) {
    return {
      status: 'provider-unavailable',
      stores: [],
      message:
        Platform.OS === 'ios'
          ? 'Apple MapKit search requires an iOS development build (not available in Expo Go). Add a store manually or open Apple Maps below.'
          : 'Built-in Apple MapKit search is iOS-only. Add a store manually or open your Maps app below.',
    };
  }

  try {
    const query = params.query?.trim() || 'grocery store supermarket';
    const raw = await adapter.searchNative(
      query,
      params.origin.latitude,
      params.origin.longitude,
      milesToMeters(params.radiusMiles),
    );

    const mapped = raw.map((item, idx) => ({
      id: item.providerId ? `mk-${item.providerId}` : `mk-${idx}-${item.name}`,
      name: item.name,
      address: item.address || undefined,
      latitude: item.latitude,
      longitude: item.longitude,
      provider: 'apple-mapkit' as const,
      providerId: item.providerId,
    }));

    const stores = processDiscoveredStores(mapped, {
      origin: params.origin,
      maxMiles: params.radiusMiles,
    });

    if (stores.length === 0) {
      return {
        status: 'empty',
        stores: [],
        message: `No grocery stores found within ${params.radiusMiles} ${params.radiusMiles === 1 ? 'mile' : 'miles'}. Try expanding the distance filter or adding a store manually.`,
      };
    }

    return { status: 'ok', stores };
  } catch (err) {
    if (isLikelyOfflineError(err)) {
      return {
        status: 'offline',
        stores: [],
        message: 'Could not reach Apple Maps while offline. Saved stores and manual entry remain available.',
      };
    }
    return {
      status: 'error',
      stores: [],
      message: 'Could not search nearby stores right now. You can add a store manually instead.',
    };
  }
}

function currentMapsPlatform(): 'ios' | 'android' | 'web' {
  if (Platform.OS === 'ios') return 'ios';
  if (Platform.OS === 'android') return 'android';
  return 'web';
}

/** Opens Apple Maps on iOS or the appropriate installed Maps app on other platforms. */
export async function openStoreDirections(
  store: Pick<DiscoveredStore, 'name' | 'address' | 'latitude' | 'longitude'>,
): Promise<boolean> {
  const platform = currentMapsPlatform();
  const url = buildDirectionsUrl(store, platform);
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    if (platform !== 'web') {
      try {
        await Linking.openURL(buildDirectionsUrl(store, 'web'));
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }
}

/** Opens the installed Maps app to browse grocery stores near the current coordinates. */
export async function openMapsStoreSearch(query: string, origin: Coordinates | null): Promise<boolean> {
  const platform = currentMapsPlatform();
  const url = buildMapsSearchUrl(query, origin, platform);
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    if (platform !== 'web') {
      try {
        await Linking.openURL(buildMapsSearchUrl(query, origin, 'web'));
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_id?: number;
    name?: string;
    housenumber?: string;
    street?: string;
    city?: string;
    state?: string;
    postcode?: string;
  };
}

function formatPhotonAddress(p?: PhotonFeature['properties']): string | undefined {
  if (!p) return undefined;
  const line1 = [p.housenumber, p.street].filter(Boolean).join(' ').trim();
  const line2 = [p.city, p.state].filter(Boolean).join(', ').trim();
  const full = [line1, line2].filter(Boolean).join(', ').trim();
  return full || undefined;
}

export interface NearbyAutofillAdapter extends StoreSearchAdapter {
  fetchFallback?: (
    query: string,
    origin: Coordinates | null,
    signal?: AbortSignal,
  ) => Promise<Omit<DiscoveredStore, 'distanceMiles'>[]>;
}

async function fetchPhotonNearbyStores(
  query: string,
  origin: Coordinates,
  signal?: AbortSignal,
): Promise<Omit<DiscoveredStore, 'distanceMiles'>[]> {
  const params = new URLSearchParams({
    q: query,
    limit: '8',
    // Round to ~1 km neighborhood precision so exact GPS coordinates are not sent to a third-party service.
    lat: origin.latitude.toFixed(2),
    lon: origin.longitude.toFixed(2),
  });
  const res = await fetch(`https://photon.komoot.io/api/?${params.toString()}`, {
    signal,
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { features?: PhotonFeature[] };
  const features = Array.isArray(data?.features) ? data.features : [];
  const results: Omit<DiscoveredStore, 'distanceMiles'>[] = [];

  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    const name = f.properties?.name?.trim();
    if (!name) continue;
    const coords = f.geometry?.coordinates;
    const longitude = Array.isArray(coords) && Number.isFinite(coords[0]) ? coords[0] : undefined;
    const latitude = Array.isArray(coords) && Number.isFinite(coords[1]) ? coords[1] : undefined;
    results.push({
      id: f.properties?.osm_id ? `osm-${f.properties.osm_id}` : `osm-${i}-${name}`,
      name,
      address: formatPhotonAddress(f.properties),
      latitude,
      longitude,
      provider: 'manual',
    });
  }
  return results;
}

/**
 * Checks nearby stores for a typed store name and returns the single best match
 * for autofill. Uses Apple MapKit on iOS dev/prod builds and falls back to the
 * free OpenStreetMap Photon API on Web/Android/Expo Go.
 */
export async function findBestNearbyStoreMatch(
  params: {
    query: string;
    origin: Coordinates | null;
    radiusMiles?: StoreDistanceMiles;
    signal?: AbortSignal;
  },
  adapter: NearbyAutofillAdapter = defaultSearchAdapter,
): Promise<DiscoveredStore | null> {
  const trimmed = params.query.trim();
  if (trimmed.length < 2 || !params.origin || !adapter.isOnline()) return null;

  const radiusMiles: StoreDistanceMiles = params.radiusMiles ?? 25;

  if (adapter.isNativeSearchAvailable()) {
    const outcome = await searchNearbyGroceryStores(
      { origin: params.origin, radiusMiles, query: trimmed },
      adapter,
    );
    if (outcome.status === 'ok') {
      return findBestMatchingStore(trimmed, outcome.stores);
    }
    return null;
  }

  try {
    const fetcher = adapter.fetchFallback ?? fetchPhotonNearbyStores;
    const raw = await fetcher(trimmed, params.origin, params.signal);
    if (params.signal?.aborted || raw.length === 0) return null;
    const processed = processDiscoveredStores(raw, {
      origin: params.origin,
      maxMiles: radiusMiles,
    });
    return findBestMatchingStore(trimmed, processed);
  } catch {
    return null;
  }
}
