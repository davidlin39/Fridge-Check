import { describe, expect, it } from 'vitest';

import {
  buildDirectionsUrl,
  buildMapsSearchUrl,
  dedupeStores,
  DISTANCE_OPTIONS_MILES,
  formatDistanceMiles,
  haversineMiles,
  isSameStore,
  milesToMeters,
  processDiscoveredStores,
  selectSavedStore,
  setSavedStoreLabel,
  toggleFavoriteSavedStore,
  upsertSavedStore,
} from '@/domain/stores';
import type { Coordinates, DiscoveredStore, SavedStore } from '@/domain/types';

const CORNELL: Coordinates = { latitude: 42.4534, longitude: -76.4735 };
const NYC: Coordinates = { latitude: 40.7128, longitude: -74.006 };

describe('haversineMiles & distance helpers', () => {
  it('returns 0 for identical coordinates', () => {
    expect(haversineMiles(CORNELL, CORNELL)).toBeCloseTo(0, 6);
  });

  it('computes accurate straight-line distance between two known points', () => {
    // Ithaca, NY to NYC is ~174–177 miles straight-line.
    const dist = haversineMiles(CORNELL, NYC);
    expect(dist).toBeGreaterThan(170);
    expect(dist).toBeLessThan(180);
  });

  it('computes accurate short distances (~1 mile)', () => {
    // 1 degree of latitude is ~69.05 miles → 1/69.05 ≈ 0.01448 deg ≈ 1 mile.
    const oneMileNorth: Coordinates = {
      latitude: CORNELL.latitude + 1 / 69.05,
      longitude: CORNELL.longitude,
    };
    expect(haversineMiles(CORNELL, oneMileNorth)).toBeCloseTo(1, 1);
  });

  it('exposes the 1, 3, 5, 10, 25 mile distance options', () => {
    expect(DISTANCE_OPTIONS_MILES).toEqual([1, 3, 5, 10, 25]);
  });

  it('converts miles to meters accurately', () => {
    expect(milesToMeters(1)).toBeCloseTo(1609.344, 3);
    expect(milesToMeters(5)).toBeCloseTo(8046.72, 2);
  });

  it('formats distance strings cleanly', () => {
    expect(formatDistanceMiles(null)).toBe('');
    expect(formatDistanceMiles(0.04)).toBe('<0.1 mi');
    expect(formatDistanceMiles(1.26)).toBe('1.3 mi');
    expect(formatDistanceMiles(14.8)).toBe('15 mi');
  });
});

describe('dedupeStores & processDiscoveredStores', () => {
  it('deduplicates stores sharing the same providerId', () => {
    const stores: DiscoveredStore[] = [
      {
        id: '1',
        name: "Trader Joe's",
        address: '100 Main St',
        latitude: 42.44,
        longitude: -76.5,
        distanceMiles: 1.1,
        provider: 'apple-mapkit',
        providerId: 'mk:123',
      },
      {
        id: '2',
        name: "Trader Joe's",
        address: '100 Main St',
        latitude: 42.44,
        longitude: -76.5,
        distanceMiles: 1.1,
        provider: 'apple-mapkit',
        providerId: 'mk:123',
      },
    ];
    expect(dedupeStores(stores)).toHaveLength(1);
  });

  it('deduplicates stores with matching normalized name within 0.05 miles', () => {
    const stores: DiscoveredStore[] = [
      {
        id: '1',
        name: 'Wegmans',
        latitude: 42.435,
        longitude: -76.51,
        distanceMiles: 1.5,
        provider: 'apple-mapkit',
      },
      {
        id: '2',
        name: 'wegmans!',
        latitude: 42.4351,
        longitude: -76.5101,
        distanceMiles: 1.5,
        provider: 'apple-mapkit',
      },
    ];
    expect(dedupeStores(stores)).toHaveLength(1);
  });

  it('keeps two locations of the same chain when far apart', () => {
    const stores: DiscoveredStore[] = [
      {
        id: '1',
        name: "Trader Joe's",
        address: '100 North Ave',
        latitude: 42.44,
        longitude: -76.5,
        distanceMiles: 1.0,
        provider: 'apple-mapkit',
      },
      {
        id: '2',
        name: "Trader Joe's",
        address: '900 South Blvd',
        latitude: 42.5,
        longitude: -76.5,
        distanceMiles: 4.5,
        provider: 'apple-mapkit',
      },
    ];
    expect(dedupeStores(stores)).toHaveLength(2);
  });

  it('computes distance, filters by maxMiles, deduplicates, and sorts nearest-first', () => {
    const raw = [
      {
        id: 'far',
        name: 'Far Mart',
        latitude: CORNELL.latitude + 0.2, // ~13.8 mi
        longitude: CORNELL.longitude,
        provider: 'apple-mapkit' as const,
      },
      {
        id: 'mid',
        name: 'Wegmans',
        latitude: CORNELL.latitude + 0.04, // ~2.76 mi
        longitude: CORNELL.longitude,
        provider: 'apple-mapkit' as const,
      },
      {
        id: 'near-dup',
        name: 'GreenStar Food Co-op',
        latitude: CORNELL.latitude + 0.01, // ~0.69 mi
        longitude: CORNELL.longitude,
        provider: 'apple-mapkit' as const,
      },
      {
        id: 'near',
        name: 'GreenStar Food Co-op',
        latitude: CORNELL.latitude + 0.0101,
        longitude: CORNELL.longitude,
        provider: 'apple-mapkit' as const,
      },
    ];

    const result = processDiscoveredStores(raw, {
      origin: CORNELL,
      maxMiles: 5,
    });

    expect(result.map((s) => s.name)).toEqual(['GreenStar Food Co-op', 'Wegmans']);
    expect(result[0].distanceMiles!).toBeLessThan(result[1].distanceMiles!);
  });
});

describe('saved store management (manual selection, favorites, labels)', () => {
  let seq = 0;
  const genId = () => `store-${++seq}`;
  const now = '2026-12-18T12:00:00.000Z';

  it('manually adds and selects a store without location coordinates', () => {
    const list = upsertSavedStore(
      [],
      {
        name: "Trader Joe's",
        label: 'Weekly run',
        address: 'Downtown Plaza',
        provider: 'manual',
        selected: true,
      },
      genId,
      now,
    );

    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      name: "Trader Joe's",
      label: 'Weekly run',
      address: 'Downtown Plaza',
      provider: 'manual',
      selected: true,
      favorite: false,
    });
  });

  it('deduplicates when saving the same store twice and keeps only one selected', () => {
    const first = upsertSavedStore(
      [],
      { name: 'Aldi', address: '12 Elm St', provider: 'manual', selected: true },
      genId,
      now,
    );
    const second = upsertSavedStore(
      first,
      { name: 'Wegmans', address: '500 Meadow St', provider: 'manual', selected: true },
      genId,
      now,
    );

    expect(second).toHaveLength(2);
    expect(second.filter((s) => s.selected)).toHaveLength(1);
    expect(second.find((s) => s.selected)?.name).toBe('Wegmans');

    // Re-saving Aldi updates existing record rather than creating a duplicate.
    const third = upsertSavedStore(
      second,
      { name: 'aldi', address: '12 Elm St', provider: 'manual', favorite: true },
      genId,
      now,
    );
    expect(third).toHaveLength(2);
    expect(third.find((s) => s.name.toLowerCase() === 'aldi')?.favorite).toBe(true);
  });

  it('selects, toggles favorite, and updates personal label', () => {
    const base: SavedStore[] = [
      {
        id: 'a',
        name: 'Store A',
        provider: 'manual',
        favorite: false,
        selected: false,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'b',
        name: 'Store B',
        provider: 'manual',
        favorite: false,
        selected: true,
        createdAt: now,
        updatedAt: now,
      },
    ];

    const selected = selectSavedStore(base, 'a', now);
    expect(selected.find((s) => s.id === 'a')?.selected).toBe(true);
    expect(selected.find((s) => s.id === 'b')?.selected).toBe(false);

    const fav = toggleFavoriteSavedStore(selected, 'a', now);
    expect(fav.find((s) => s.id === 'a')?.favorite).toBe(true);

    const labeled = setSavedStoreLabel(fav, 'a', '  Produce spot  ', now);
    expect(labeled.find((s) => s.id === 'a')?.label).toBe('Produce spot');

    const cleared = setSavedStoreLabel(labeled, 'a', '   ', now);
    expect(cleared.find((s) => s.id === 'a')?.label).toBeUndefined();
  });

  it('identifies matching stores with isSameStore', () => {
    expect(
      isSameStore(
        { name: 'Wegmans', address: '500 S Meadow St' },
        { name: 'wegmans', address: '500 S Meadow St' },
      ),
    ).toBe(true);
    expect(
      isSameStore(
        { name: 'Store A', providerId: 'mk:99' },
        { name: 'Store A Renamed', providerId: 'mk:99' },
      ),
    ).toBe(true);
  });
});

describe('navigation URLs', () => {
  const store = {
    name: "Trader Joe's",
    address: '100 Main St',
    latitude: 42.44,
    longitude: -76.5,
  };

  it('builds Apple Maps URL on iOS', () => {
    const url = buildDirectionsUrl(store, 'ios');
    expect(url).toContain('maps://?daddr=42.44,-76.5');
    expect(url).toContain('q=Trader%20Joe');
  });

  it('builds geo: URL on Android for installed maps apps', () => {
    const url = buildDirectionsUrl(store, 'android');
    expect(url).toContain('geo:42.44,-76.5?q=42.44,-76.5');
  });

  it('builds fallback address URL when coordinates are absent', () => {
    const url = buildDirectionsUrl({ name: 'Corner Market', address: '5 Oak St' }, 'ios');
    expect(url).toContain('maps://?daddr=');
    expect(url).toContain('Corner%20Market');
  });

  it('builds Maps search URL for platform fallback', () => {
    expect(buildMapsSearchUrl('grocery store', CORNELL, 'ios')).toContain('maps://?q=');
    expect(buildMapsSearchUrl('grocery store', CORNELL, 'android')).toContain('geo:42.4534,-76.4735?q=');
  });
});
