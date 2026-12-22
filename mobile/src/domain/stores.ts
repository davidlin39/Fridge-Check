/**
 * Pure domain logic for Nearby Grocery Store Discovery:
 * - Local Haversine straight-line distance calculation (miles)
 * - Configurable search radius options (1, 3, 5, 10, 25 miles)
 * - Store deduplication (providerId, normalized name+address, proximity)
 * - Query/radius filtering and sorting
 * - Platform-appropriate Maps directions & search URL builders
 */

import type {
  Coordinates,
  DiscoveredStore,
  SavedStore,
  StoreDistanceMiles,
  StoreProvider,
} from '@/domain/types';

export const DISTANCE_OPTIONS_MILES: readonly StoreDistanceMiles[] = [1, 3, 5, 10, 25];

export const DEFAULT_DISTANCE_MILES: StoreDistanceMiles = 5;

const EARTH_RADIUS_MILES = 3958.7613;
const METERS_PER_MILE = 1609.344;
/** Two same-named stores within ~0.05 miles (~80m) are treated as duplicates. */
const DUPLICATE_PROXIMITY_MILES = 0.05;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Straight-line distance in miles between two WGS84 coordinates via the Haversine formula. */
export function haversineMiles(a: Coordinates, b: Coordinates): number {
  if (
    !Number.isFinite(a.latitude) ||
    !Number.isFinite(a.longitude) ||
    !Number.isFinite(b.latitude) ||
    !Number.isFinite(b.longitude)
  ) {
    return NaN;
  }
  const dLat = toRadians(b.latitude - a.latitude);
  const dLon = toRadians(b.longitude - a.longitude);
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);

  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  return EARTH_RADIUS_MILES * c;
}

export function milesToMeters(miles: number): number {
  return miles * METERS_PER_MILE;
}

export function formatDistanceMiles(miles: number | null): string {
  if (miles === null || !Number.isFinite(miles)) return '';
  if (miles < 0.1) return '<0.1 mi';
  if (miles < 10) return `${miles.toFixed(1)} mi`;
  return `${Math.round(miles)} mi`;
}

export function normalizeStoreText(text?: string): string {
  return (text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Stable deduplication key for a store. */
export function storeIdentityKey(
  store: Pick<DiscoveredStore, 'name' | 'address' | 'providerId'>,
): string {
  const pid = store.providerId?.trim();
  if (pid) return `pid:${pid.toLowerCase()}`;
  const name = normalizeStoreText(store.name);
  const addr = normalizeStoreText(store.address);
  return addr ? `${name}|${addr}` : name;
}

/** Returns true when two store records refer to the same physical store. */
export function isSameStore(
  a: Pick<DiscoveredStore, 'name' | 'address' | 'providerId' | 'latitude' | 'longitude'>,
  b: Pick<DiscoveredStore, 'name' | 'address' | 'providerId' | 'latitude' | 'longitude'>,
): boolean {
  if (a.providerId && b.providerId && a.providerId.trim().toLowerCase() === b.providerId.trim().toLowerCase()) {
    return true;
  }
  const nameA = normalizeStoreText(a.name);
  const nameB = normalizeStoreText(b.name);
  if (!nameA || nameA !== nameB) return false;

  const addrA = normalizeStoreText(a.address);
  const addrB = normalizeStoreText(b.address);
  if (addrA && addrB && addrA === addrB) return true;

  if (
    a.latitude !== undefined &&
    a.longitude !== undefined &&
    b.latitude !== undefined &&
    b.longitude !== undefined
  ) {
    const dist = haversineMiles(
      { latitude: a.latitude, longitude: a.longitude },
      { latitude: b.latitude, longitude: b.longitude },
    );
    if (Number.isFinite(dist) && dist <= DUPLICATE_PROXIMITY_MILES) return true;
  }

  return !addrA && !addrB;
}

/**
 * Deduplicates discovered stores while preferring entries with richer metadata
 * (providerId, address, coordinates, or closer distance).
 */
export function dedupeStores<
  T extends Pick<
    DiscoveredStore,
    'name' | 'address' | 'providerId' | 'latitude' | 'longitude' | 'distanceMiles'
  >,
>(stores: T[]): T[] {
  const out: T[] = [];
  for (const candidate of stores) {
    if (!normalizeStoreText(candidate.name)) continue;
    const idx = out.findIndex((existing) => isSameStore(existing, candidate));
    if (idx === -1) {
      out.push(candidate);
      continue;
    }
    const existing = out[idx];
    const candidateScore =
      (candidate.providerId ? 2 : 0) +
      (candidate.address ? 1 : 0) +
      (candidate.latitude !== undefined && candidate.longitude !== undefined ? 1 : 0);
    const existingScore =
      (existing.providerId ? 2 : 0) +
      (existing.address ? 1 : 0) +
      (existing.latitude !== undefined && existing.longitude !== undefined ? 1 : 0);
    if (candidateScore > existingScore) {
      out[idx] = candidate;
    }
  }
  return out;
}

/** Computes Haversine distances, deduplicates, filters by radius/query, and sorts nearest-first. */
export function processDiscoveredStores(
  raw: Omit<DiscoveredStore, 'distanceMiles'>[],
  opts: {
    origin?: Coordinates | null;
    maxMiles?: StoreDistanceMiles;
    query?: string;
  } = {},
): DiscoveredStore[] {
  const { origin = null, maxMiles, query } = opts;
  const q = normalizeStoreText(query);

  const withDistances: DiscoveredStore[] = raw.map((item) => {
    const distanceMiles =
      origin && item.latitude !== undefined && item.longitude !== undefined
        ? haversineMiles(origin, { latitude: item.latitude, longitude: item.longitude })
        : null;
    return {
      ...item,
      distanceMiles: distanceMiles !== null && Number.isFinite(distanceMiles) ? distanceMiles : null,
    };
  });

  const deduped = dedupeStores(withDistances);

  const filtered = deduped.filter((s) => {
    if (maxMiles !== undefined && s.distanceMiles !== null && s.distanceMiles > maxMiles) {
      return false;
    }
    if (q) {
      const hay = `${normalizeStoreText(s.name)} ${normalizeStoreText(s.address)}`;
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return filtered.sort((a, b) => {
    if (a.distanceMiles !== null && b.distanceMiles !== null) {
      return a.distanceMiles - b.distanceMiles;
    }
    if (a.distanceMiles !== null) return -1;
    if (b.distanceMiles !== null) return 1;
    return a.name.localeCompare(b.name);
  });
}

export interface SaveStoreDraft {
  id?: string;
  name: string;
  label?: string;
  address?: string;
  latitude?: number;
  longitude?: number;
  provider?: StoreProvider;
  providerId?: string;
  favorite?: boolean;
  selected?: boolean;
}

/** Inserts or updates a saved store without creating duplicates. */
export function upsertSavedStore(
  existing: SavedStore[],
  draft: SaveStoreDraft,
  genId: () => string,
  nowIso: string = new Date().toISOString(),
): SavedStore[] {
  const name = draft.name.trim();
  if (!name) return existing;

  const candidate = {
    name,
    address: draft.address?.trim() || undefined,
    latitude: draft.latitude,
    longitude: draft.longitude,
    providerId: draft.providerId?.trim() || undefined,
  };

  const matchIdx = existing.findIndex((s) => isSameStore(s, candidate));
  const shouldSelect = draft.selected === true;

  const baseList = shouldSelect
    ? existing.map((s) => (s.selected ? { ...s, selected: false, updatedAt: nowIso } : s))
    : existing;

  if (matchIdx >= 0) {
    const prev = baseList[matchIdx];
    const updated: SavedStore = {
      ...prev,
      name,
      label: draft.label !== undefined ? draft.label.trim() || undefined : prev.label,
      address: candidate.address ?? prev.address,
      latitude: candidate.latitude ?? prev.latitude,
      longitude: candidate.longitude ?? prev.longitude,
      provider: draft.provider ?? prev.provider,
      providerId: candidate.providerId ?? prev.providerId,
      favorite: draft.favorite ?? prev.favorite,
      selected: shouldSelect ? true : draft.selected ?? prev.selected,
      updatedAt: nowIso,
    };
    return baseList.map((s, i) => (i === matchIdx ? updated : s));
  }

  const created: SavedStore = {
    id: draft.id ?? genId(),
    name,
    label: draft.label?.trim() || undefined,
    address: candidate.address,
    latitude: candidate.latitude,
    longitude: candidate.longitude,
    provider: draft.provider ?? 'manual',
    providerId: candidate.providerId,
    favorite: draft.favorite ?? false,
    selected: shouldSelect,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  return [created, ...baseList];
}

export function selectSavedStore(
  stores: SavedStore[],
  id: string,
  nowIso: string = new Date().toISOString(),
): SavedStore[] {
  return stores.map((s) =>
    s.id === id
      ? { ...s, selected: true, updatedAt: nowIso }
      : s.selected
        ? { ...s, selected: false, updatedAt: nowIso }
        : s,
  );
}

export function toggleFavoriteSavedStore(
  stores: SavedStore[],
  id: string,
  nowIso: string = new Date().toISOString(),
): SavedStore[] {
  return stores.map((s) =>
    s.id === id ? { ...s, favorite: !s.favorite, updatedAt: nowIso } : s,
  );
}

export function setSavedStoreLabel(
  stores: SavedStore[],
  id: string,
  label: string,
  nowIso: string = new Date().toISOString(),
): SavedStore[] {
  const cleaned = label.trim() || undefined;
  return stores.map((s) =>
    s.id === id ? { ...s, label: cleaned, updatedAt: nowIso } : s,
  );
}

/**
 * Ensures at most one saved store is marked `selected`, keeping the most
 * recently updated selection when conflicting rows exist across devices.
 */
export function normalizeSavedStoresSelection(stores: SavedStore[]): SavedStore[] {
  const selected = stores.filter((s) => s.selected);
  if (selected.length <= 1) return stores;
  const winner = selected.reduce((best, cur) =>
    cur.updatedAt.localeCompare(best.updatedAt) > 0 ? cur : best,
  );
  return stores.map((s) => (s.selected && s.id !== winner.id ? { ...s, selected: false } : s));
}

/**
 * Merges locally cached/offline saved stores into remote stores when
 * reconnecting so offline edits are never silently discarded.
 */
export function mergeOfflineSavedStores(
  remote: SavedStore[],
  local: SavedStore[],
): SavedStore[] {
  if (!local.length) return normalizeSavedStoresSelection(remote);
  const merged = [...remote];
  for (const loc of local) {
    const idx = merged.findIndex((r) => r.id === loc.id || isSameStore(r, loc));
    if (idx === -1) {
      merged.unshift(loc);
    } else if (loc.updatedAt.localeCompare(merged[idx].updatedAt) > 0) {
      merged[idx] = { ...merged[idx], ...loc, id: merged[idx].id };
    }
  }
  return normalizeSavedStoresSelection(merged);
}

/**
 * Builds a directions URL that opens Apple Maps on iOS, the native Maps app
 * via `geo:` on Android, and a web Maps link on Web.
 */
export function buildDirectionsUrl(
  store: Pick<DiscoveredStore, 'name' | 'address' | 'latitude' | 'longitude'>,
  platform: 'ios' | 'android' | 'web',
): string {
  const hasCoords =
    store.latitude !== undefined &&
    store.longitude !== undefined &&
    Number.isFinite(store.latitude) &&
    Number.isFinite(store.longitude);
  const destinationText = [store.name, store.address].filter(Boolean).join(', ');
  const encodedDest = encodeURIComponent(destinationText || store.name);

  if (platform === 'ios') {
    if (hasCoords) {
      return `maps://?daddr=${store.latitude},${store.longitude}&q=${encodeURIComponent(store.name)}`;
    }
    return `maps://?daddr=${encodedDest}`;
  }

  if (platform === 'android') {
    const destination = hasCoords
      ? encodeURIComponent(`${store.latitude},${store.longitude}`)
      : encodedDest;
    return `https://www.google.com/maps/dir/?api=1&destination=${destination}`;
  }

  if (hasCoords) {
    return `https://maps.apple.com/?daddr=${store.latitude},${store.longitude}&q=${encodeURIComponent(store.name)}`;
  }
  return `https://maps.apple.com/?daddr=${encodedDest}`;
}

/** Builds a native Maps app search URL for grocery stores when in-app search isn't available. */
export function buildMapsSearchUrl(
  query: string,
  origin: Coordinates | null,
  platform: 'ios' | 'android' | 'web',
): string {
  const q = encodeURIComponent(query.trim() || 'grocery store');
  if (platform === 'ios') {
    return origin
      ? `maps://?q=${q}&sll=${origin.latitude},${origin.longitude}`
      : `maps://?q=${q}`;
  }
  if (platform === 'android') {
    return origin
      ? `geo:${origin.latitude},${origin.longitude}?q=${q}`
      : `geo:0,0?q=${q}`;
  }
  return origin
    ? `https://maps.apple.com/?q=${q}&sll=${origin.latitude},${origin.longitude}`
    : `https://maps.apple.com/?q=${q}`;
}

/**
 * Picks the single best-matching store for a typed query using name relevance
 * (exact > prefix > word-prefix > substring > token overlap) with a distance
 * bonus so closer locations win ties. Returns null if no candidate matches.
 */
export function findBestMatchingStore<
  T extends Pick<DiscoveredStore, 'name' | 'address' | 'distanceMiles'>,
>(query: string, candidates: readonly T[]): T | null {
  const q = normalizeStoreText(query);
  if (q.length < 2 || candidates.length === 0) return null;

  const qTokens = q.split(' ').filter(Boolean);
  let best: T | null = null;
  let bestScore = 0;

  for (const store of candidates) {
    const name = normalizeStoreText(store.name);
    if (!name) continue;
    const addr = normalizeStoreText(store.address);
    const nameTokens = name.split(' ').filter(Boolean);

    let textScore = 0;
    if (name === q) {
      textScore = 100;
    } else if (name.startsWith(q)) {
      textScore = 75;
    } else if (nameTokens.some((t) => t.startsWith(q))) {
      textScore = 60;
    } else if (name.includes(q)) {
      textScore = 45;
    } else if (qTokens.length > 0) {
      const hay = `${name} ${addr}`;
      const matched = qTokens.filter(
        (qt) => nameTokens.some((nt) => nt.startsWith(qt)) || hay.includes(qt),
      ).length;
      if (matched > 0) {
        textScore = Math.round((matched / qTokens.length) * 35);
      }
    }

    if (textScore === 0) continue;

    const distanceBonus =
      store.distanceMiles !== null && Number.isFinite(store.distanceMiles)
        ? Math.max(0, 20 - store.distanceMiles)
        : 0;
    const totalScore = textScore + distanceBonus;

    if (totalScore > bestScore) {
      bestScore = totalScore;
      best = store;
    }
  }

  return best;
}
