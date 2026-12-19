import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Brand, Radius, Spacing } from '@/constants/theme';
import {
  DEFAULT_DISTANCE_MILES,
  DISTANCE_OPTIONS_MILES,
  formatDistanceMiles,
  isSameStore,
  normalizeStoreText,
} from '@/domain/stores';
import {
  rankStores,
  tripsFromPurchases,
} from '@/domain/storePreferences';
import type {
  Coordinates,
  DiscoveredStore,
  SavedStore,
  StoreDistanceMiles,
} from '@/domain/types';
import { useTheme } from '@/hooks/use-theme';
import {
  openMapsStoreSearch,
  openStoreDirections,
  requestCurrentLocation,
  searchNearbyGroceryStores,
} from '@/services/stores';
import { useAppStore } from '@/store/AppContext';

export default function NearbyStoresScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const {
    state,
    saveStore,
    selectStore,
    toggleFavoriteStore,
    setStoreLabel,
    removeSavedStore,
  } = useAppStore();

  const [query, setQuery] = useState('');
  const [distanceMiles, setDistanceMiles] = useState<StoreDistanceMiles>(
    state.storePrefs?.maxDistanceMiles ?? DEFAULT_DISTANCE_MILES,
  );
  const [origin, setOrigin] = useState<Coordinates | null>(null);
  const [locating, setLocating] = useState(false);
  const [searching, setSearching] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{
    tone: 'info' | 'warn';
    message: string;
    showOpenMaps?: boolean;
  } | null>(null);
  const [nearby, setNearby] = useState<DiscoveredStore[]>([]);
  const [hasSearchedNearby, setHasSearchedNearby] = useState(false);

  // Manual store entry form (always works without location permission or internet).
  const [manualOpen, setManualOpen] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualAddress, setManualAddress] = useState('');
  const [manualLabel, setManualLabel] = useState('');

  // Inline personal label editor for saved stores.
  const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
  const [labelDraft, setLabelDraft] = useState('');

  const savedStores = useMemo(() => state.savedStores ?? [], [state.savedStores]);
  const allTrips = useMemo(() => {
    const explicit = state.shoppingTrips ?? [];
    const derived = tripsFromPurchases(state.purchases ?? [], savedStores, explicit);
    return [...explicit, ...derived];
  }, [state.shoppingTrips, state.purchases, savedStores]);

  const runNearbySearch = async (
    coords: Coordinates,
    radius: StoreDistanceMiles,
    searchQuery: string,
  ) => {
    setSearching(true);
    setHasSearchedNearby(true);
    const result = await searchNearbyGroceryStores({
      origin: coords,
      radiusMiles: radius,
      query: searchQuery,
    });
    setSearching(false);

    if (result.status === 'ok') {
      setNearby(result.stores);
      setStatusBanner(null);
      return;
    }

    setNearby([]);
    setStatusBanner({
      tone:
        result.status === 'empty' || result.status === 'provider-unavailable'
          ? 'info'
          : 'warn',
      message:
        result.status === 'provider-unavailable' && Platform.OS === 'web'
          ? 'Location found! Built-in Apple MapKit search is iOS-only — open Maps near you or add a store manually below.'
          : result.message,
      showOpenMaps: result.status === 'provider-unavailable' || result.status === 'empty',
    });
  };

  /** Explicitly requests foreground location ONLY when the user taps this button. */
  const handleUseCurrentLocation = async () => {
    setLocating(true);
    setStatusBanner(null);
    const loc = await requestCurrentLocation();
    setLocating(false);

    if (loc.status !== 'ok') {
      setStatusBanner({
        tone: 'warn',
        message: loc.message,
        showOpenMaps: true,
      });
      return;
    }

    setOrigin(loc.coords);
    await runNearbySearch(loc.coords, distanceMiles, query);
  };

  const handleSelectDistance = (miles: StoreDistanceMiles) => {
    setDistanceMiles(miles);
    if (origin) {
      void runNearbySearch(origin, miles, query);
    }
  };

  const handleSearchSubmit = () => {
    if (origin) {
      void runNearbySearch(origin, distanceMiles, query);
    }
  };

  const handleAddManualStore = () => {
    const trimmed = manualName.trim();
    if (!trimmed) return;
    saveStore({
      name: trimmed,
      address: manualAddress.trim() || undefined,
      label: manualLabel.trim() || undefined,
      provider: 'manual',
      selected: true,
    });
    setManualName('');
    setManualAddress('');
    setManualLabel('');
    setManualOpen(false);
  };

  const matchingSaved = (store: DiscoveredStore): SavedStore | undefined =>
    savedStores.find((s) => isSameStore(s, store));

  const rankedSaved = useMemo(() => {
    const q = normalizeStoreText(query);
    const list = q
      ? savedStores.filter((s) => {
          const hay = normalizeStoreText(`${s.name} ${s.label ?? ''} ${s.address ?? ''}`);
          return hay.includes(q);
        })
      : savedStores;

    return rankStores(list, allTrips, {
      origin,
      prefs: state.storePrefs,
    });
  }, [savedStores, query, allTrips, origin, state.storePrefs]);

  const rankedNearby = useMemo(
    () =>
      rankStores(
        nearby.map((s) => {
          const saved = savedStores.find((sv) => isSameStore(sv, s));
          return {
            ...s,
            favorite: Boolean(saved?.favorite),
            selected: Boolean(saved?.selected),
            id: saved?.id ?? s.id,
            _raw: s,
          };
        }),
        allTrips,
        { origin, prefs: state.storePrefs },
      ),
    [nearby, savedStores, allTrips, origin, state.storePrefs],
  );

  const handleToggleFavoriteDiscovered = (store: DiscoveredStore) => {
    const existing = matchingSaved(store);
    if (existing) {
      toggleFavoriteStore(existing.id);
    } else {
      saveStore({
        name: store.name,
        address: store.address,
        latitude: store.latitude,
        longitude: store.longitude,
        provider: store.provider,
        providerId: store.providerId,
        favorite: true,
      });
    }
  };

  const handleSelectDiscovered = (store: DiscoveredStore) => {
    const existing = matchingSaved(store);
    if (existing) {
      selectStore(existing.id);
    } else {
      saveStore({
        name: store.name,
        address: store.address,
        latitude: store.latitude,
        longitude: store.longitude,
        provider: store.provider,
        providerId: store.providerId,
        selected: true,
      });
    }
  };

  const mapsAppName = Platform.OS === 'ios' ? 'Apple Maps' : 'Maps';

  return (
    <View
      style={[
        styles.root,
        { backgroundColor: theme.background, paddingTop: insets.top + Spacing.two },
      ]}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          style={[styles.backBtn, { backgroundColor: theme.backgroundElement }]}
          hitSlop={8}>
          <Ionicons name="chevron-back" size={20} color={theme.text} />
        </Pressable>
        <View style={styles.headerCenter}>
          <Text style={[styles.headerTitle, { color: theme.text }]}>Nearby Stores</Text>
          <Text style={[styles.headerSub, { color: theme.textSecondary }]}>
            Find grocery stores &amp; save your favorites
          </Text>
        </View>
        <View style={styles.backBtn} />
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled">
        {/* Search bar + Current location button + Distance filters */}
        <Card style={styles.searchCard}>
          <View
            style={[
              styles.searchRow,
              { backgroundColor: theme.background, borderColor: theme.border },
            ]}>
            <Ionicons name="search" size={17} color={theme.textSecondary} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={handleSearchSubmit}
              returnKeyType="search"
              placeholder="Search supermarkets, Trader Joe's, Kroger…"
              placeholderTextColor={theme.textSecondary}
              style={[styles.searchInput, { color: theme.text }]}
            />
            {query.length > 0 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                onPress={() => setQuery('')}
                hitSlop={8}>
                <Ionicons name="close-circle" size={17} color={theme.textSecondary} />
              </Pressable>
            )}
          </View>

          <View style={styles.actionRow}>
            <Button
              title={locating ? 'Locating…' : origin ? 'Refresh location' : 'Use current location'}
              icon="locate-outline"
              compact
              onPress={handleUseCurrentLocation}
              disabled={locating || searching}
              style={styles.flexBtn}
            />
            <Button
              title={manualOpen ? 'Hide manual' : 'Add manually'}
              variant="soft"
              icon="add-outline"
              compact
              onPress={() => setManualOpen((o) => !o)}
            />
          </View>

          {origin && (
            <View
              style={[
                styles.locationActivePill,
                { backgroundColor: Brand.green100, borderColor: Brand.green300 },
              ]}>
              <Ionicons name="checkmark-circle" size={15} color={Brand.green900} />
              <Text style={styles.locationActiveText} numberOfLines={1}>
                Location active ({origin.latitude.toFixed(4)}, {origin.longitude.toFixed(4)})
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear current location"
                onPress={() => {
                  setOrigin(null);
                  setNearby([]);
                  setStatusBanner(null);
                }}
                hitSlop={8}>
                <Ionicons name="close-circle" size={16} color={Brand.green900} />
              </Pressable>
            </View>
          )}

          <View style={styles.distanceWrap}>
            <Text style={[styles.distanceLabel, { color: theme.textSecondary }]}>
              SEARCH RADIUS
            </Text>
            <View style={styles.distanceRow}>
              {DISTANCE_OPTIONS_MILES.map((miles) => {
                const active = distanceMiles === miles;
                return (
                  <Pressable
                    key={miles}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => handleSelectDistance(miles)}
                    style={[
                      styles.distanceChip,
                      {
                        backgroundColor: active ? Brand.green900 : theme.backgroundElement,
                        borderColor: active ? Brand.green900 : theme.border,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.distanceChipText,
                        { color: active ? '#FFFFFF' : theme.textSecondary },
                      ]}>
                      {miles} mi
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </Card>

        {/* Manual Store Entry Form */}
        {manualOpen && (
          <Card style={[styles.manualCard, { borderColor: Brand.green500 }]}>
            <Text style={[styles.cardTitle, { color: theme.text }]}>Add a store manually</Text>
            <Text style={[styles.cardHint, { color: theme.textSecondary }]}>
              Works offline and without granting location access.
            </Text>
            <TextInput
              value={manualName}
              onChangeText={setManualName}
              placeholder="Store name (e.g. Trader Joe's)"
              placeholderTextColor={theme.textSecondary}
              style={[
                styles.textInput,
                { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
              ]}
            />
            <TextInput
              value={manualLabel}
              onChangeText={setManualLabel}
              placeholder="Personal label (optional, e.g. Weekly run)"
              placeholderTextColor={theme.textSecondary}
              style={[
                styles.textInput,
                { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
              ]}
            />
            <TextInput
              value={manualAddress}
              onChangeText={setManualAddress}
              placeholder="Address or neighborhood (optional)"
              placeholderTextColor={theme.textSecondary}
              style={[
                styles.textInput,
                { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
              ]}
            />
            <View style={styles.manualActions}>
              <Button
                title="Cancel"
                variant="ghost"
                compact
                onPress={() => setManualOpen(false)}
              />
              <Button
                title="Save & select store"
                icon="checkmark-outline"
                compact
                disabled={manualName.trim().length === 0}
                onPress={handleAddManualStore}
              />
            </View>
          </Card>
        )}

        {/* Graceful status / permission / fallback banner */}
        {statusBanner && (
          <Card
            style={[
              styles.bannerCard,
              {
                borderColor: statusBanner.tone === 'warn' ? Brand.amber : theme.border,
              },
            ]}>
            <View style={styles.bannerTop}>
              <Ionicons
                name={
                  statusBanner.tone === 'warn'
                    ? 'alert-circle-outline'
                    : 'information-circle-outline'
                }
                size={18}
                color={statusBanner.tone === 'warn' ? Brand.amber : Brand.green700}
              />
              <Text style={[styles.bannerText, { color: theme.text }]}>
                {statusBanner.message}
              </Text>
            </View>
            {statusBanner.showOpenMaps && (
              <View style={styles.bannerActions}>
                <Button
                  title={`Browse in ${mapsAppName}`}
                  variant="soft"
                  icon="map-outline"
                  compact
                  onPress={() => void openMapsStoreSearch(query || 'grocery store', origin)}
                />
                {!manualOpen && (
                  <Button
                    title="Add manually"
                    variant="ghost"
                    icon="add-outline"
                    compact
                    onPress={() => setManualOpen(true)}
                  />
                )}
              </View>
            )}
          </Card>
        )}

        {/* Loading indicator during nearby search */}
        {(locating || searching) && (
          <Card style={styles.loadingCard}>
            <ActivityIndicator color={Brand.green700} />
            <Text style={[styles.loadingText, { color: theme.textSecondary }]}>
              {locating
                ? 'Getting your current location…'
                : `Searching grocery stores within ${distanceMiles} mi…`}
            </Text>
          </Card>
        )}

        {/* Nearby search results */}
        {hasSearchedNearby && !searching && rankedNearby.length > 0 && (
          <View style={styles.section}>
            <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>
              NEARBY GROCERY STORES ({rankedNearby.length})
            </Text>
            {rankedNearby.map(({ store: entry, breakdown }) => {
              const store = entry._raw;
              const saved = matchingSaved(store);
              const isFav = Boolean(saved?.favorite);
              const isSel = Boolean(saved?.selected);
              const distText = formatDistanceMiles(store.distanceMiles);
              return (
                <Card
                  key={store.id}
                  style={[
                    styles.storeCard,
                    isSel && { borderColor: Brand.green500, borderWidth: 1.5 },
                  ]}>
                  <View style={styles.storeTop}>
                    <View style={styles.storeTitleWrap}>
                      <View style={styles.storeNameRow}>
                        <Text style={[styles.storeName, { color: theme.text }]} numberOfLines={2}>
                          {store.name}
                        </Text>
                        {breakdown.isPrimary && <Badge label="Primary" tone="green" />}
                        {isSel && !breakdown.isPrimary && <Badge label="Selected" tone="green" />}
                      </View>
                      <View style={styles.storeMetaRow}>
                        {distText !== '' && <Badge label={distText} tone="neutral" />}
                        <Badge
                          label={store.provider === 'apple-mapkit' ? 'Apple Maps' : 'Manual'}
                          tone="neutral"
                        />
                      </View>
                      {store.address && (
                        <Text style={[styles.storeAddress, { color: theme.textSecondary }]}>
                          {store.address}
                        </Text>
                      )}
                      {breakdown.explanations.map((line) => (
                        <Text key={line} style={styles.explanationText}>
                          {line}
                        </Text>
                      ))}
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={
                        isFav ? `Unfavorite ${store.name}` : `Favorite ${store.name}`
                      }
                      onPress={() => handleToggleFavoriteDiscovered(store)}
                      style={[styles.favBtn, { backgroundColor: theme.backgroundElement }]}
                      hitSlop={6}>
                      <Ionicons
                        name={isFav ? 'heart' : 'heart-outline'}
                        size={18}
                        color={isFav ? Brand.red : theme.textSecondary}
                      />
                    </Pressable>
                  </View>

                  <View style={styles.storeActions}>
                    <Button
                      title="Directions"
                      variant="soft"
                      icon="navigate-outline"
                      compact
                      onPress={() => void openStoreDirections(store)}
                    />
                    <Button
                      title={isSel ? 'Selected' : 'Select this store'}
                      variant={isSel ? 'ghost' : 'primary'}
                      icon={isSel ? 'checkmark-circle' : 'checkmark-outline'}
                      compact
                      onPress={() => handleSelectDiscovered(store)}
                    />
                  </View>
                </Card>
              );
            })}
          </View>
        )}

        {/* Saved & Favorite Stores */}
        <View style={styles.section}>
          <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>
            SAVED &amp; FAVORITE STORES ({rankedSaved.length})
          </Text>

          {rankedSaved.length === 0 ? (
            <Card style={styles.emptyCard}>
              <Ionicons name="storefront-outline" size={30} color={theme.textSecondary} />
              <Text style={[styles.emptyTitle, { color: theme.text }]}>
                {query ? 'No saved stores match your search' : 'No saved stores yet'}
              </Text>
              <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
                Tap &ldquo;Use current location&rdquo; to find nearby supermarkets, or add your
                go-to store manually.
              </Text>
            </Card>
          ) : (
            rankedSaved.map(({ store, breakdown }) => {
              const distText = formatDistanceMiles(breakdown.distanceMiles);
              const isEditingLabel = editingLabelId === store.id;
              return (
                <Card
                  key={store.id}
                  style={[
                    styles.storeCard,
                    store.selected && { borderColor: Brand.green500, borderWidth: 1.5 },
                  ]}>
                  <View style={styles.storeTop}>
                    <View style={styles.storeTitleWrap}>
                      <View style={styles.storeNameRow}>
                        <Text style={[styles.storeName, { color: theme.text }]} numberOfLines={2}>
                          {store.name}
                        </Text>
                        {breakdown.isPrimary && <Badge label="Primary" tone="green" />}
                        {store.selected && !breakdown.isPrimary && (
                          <Badge label="Selected" tone="green" />
                        )}
                      </View>
                      <View style={styles.storeMetaRow}>
                        {store.label && <Badge label={store.label} tone="amber" />}
                        {distText !== '' && <Badge label={distText} tone="neutral" />}
                        <Badge
                          label={store.provider === 'apple-mapkit' ? 'Apple Maps' : 'Manual'}
                          tone="neutral"
                        />
                      </View>
                      {store.address && (
                        <Text style={[styles.storeAddress, { color: theme.textSecondary }]}>
                          {store.address}
                        </Text>
                      )}
                      {breakdown.explanations.map((line) => (
                        <Text key={line} style={styles.explanationText}>
                          {line}
                        </Text>
                      ))}
                    </View>
                    <View style={styles.topRightIcons}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={
                          store.favorite ? `Unfavorite ${store.name}` : `Favorite ${store.name}`
                        }
                        onPress={() => toggleFavoriteStore(store.id)}
                        style={[styles.favBtn, { backgroundColor: theme.backgroundElement }]}
                        hitSlop={6}>
                        <Ionicons
                          name={store.favorite ? 'heart' : 'heart-outline'}
                          size={18}
                          color={store.favorite ? Brand.red : theme.textSecondary}
                        />
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${store.name}`}
                        onPress={() => removeSavedStore(store.id)}
                        style={[styles.favBtn, { backgroundColor: theme.backgroundElement }]}
                        hitSlop={6}>
                        <Ionicons name="trash-outline" size={16} color={theme.textSecondary} />
                      </Pressable>
                    </View>
                  </View>

                  {isEditingLabel && (
                    <View style={styles.labelEditRow}>
                      <TextInput
                        value={labelDraft}
                        onChangeText={setLabelDraft}
                        placeholder="Personal label (e.g. Weekend shop)"
                        placeholderTextColor={theme.textSecondary}
                        style={[
                          styles.labelInput,
                          {
                            color: theme.text,
                            borderColor: theme.border,
                            backgroundColor: theme.background,
                          },
                        ]}
                      />
                      <Button
                        title="Save"
                        compact
                        onPress={() => {
                          setStoreLabel(store.id, labelDraft);
                          setEditingLabelId(null);
                        }}
                      />
                    </View>
                  )}

                  <View style={styles.storeActions}>
                    <Button
                      title="Directions"
                      variant="soft"
                      icon="navigate-outline"
                      compact
                      onPress={() => void openStoreDirections(store)}
                    />
                    <Button
                      title={store.label ? 'Edit label' : 'Label'}
                      variant="ghost"
                      icon="pricetag-outline"
                      compact
                      onPress={() => {
                        setEditingLabelId(isEditingLabel ? null : store.id);
                        setLabelDraft(store.label ?? '');
                      }}
                    />
                    <Button
                      title={store.selected ? 'Selected' : 'Select this store'}
                      variant={store.selected ? 'ghost' : 'primary'}
                      icon={store.selected ? 'checkmark-circle' : 'checkmark-outline'}
                      compact
                      onPress={() => selectStore(store.id)}
                    />
                  </View>
                </Card>
              );
            })
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.three,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    alignItems: 'center',
    gap: 1,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  headerSub: {
    fontSize: 12,
  },
  content: {
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.five,
    gap: Spacing.three,
  },
  searchCard: {
    gap: Spacing.three,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.three,
    paddingVertical: 9,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    flexWrap: 'wrap',
  },
  flexBtn: {
    flex: 1,
  },
  distanceWrap: {
    gap: Spacing.one + 2,
  },
  distanceLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  distanceRow: {
    flexDirection: 'row',
    gap: 6,
    flexWrap: 'wrap',
  },
  distanceChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  distanceChipText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  manualCard: {
    gap: Spacing.two + 2,
    borderWidth: 1.5,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  cardHint: {
    fontSize: 12.5,
  },
  textInput: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.three,
    paddingVertical: 10,
    fontSize: 14.5,
  },
  manualActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.two,
  },
  bannerCard: {
    gap: Spacing.two + 2,
    borderWidth: 1,
  },
  bannerTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  bannerText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
  },
  bannerActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  loadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  loadingText: {
    fontSize: 13.5,
  },
  section: {
    gap: Spacing.two + 2,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.7,
    marginLeft: 2,
  },
  storeCard: {
    gap: Spacing.three,
  },
  storeTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  storeTitleWrap: {
    flex: 1,
    gap: 5,
  },
  storeNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  storeName: {
    fontSize: 16,
    fontWeight: '700',
  },
  storeMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  storeAddress: {
    fontSize: 13,
    lineHeight: 18,
  },
  explanationText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Brand.green700,
    lineHeight: 17,
  },
  topRightIcons: {
    flexDirection: 'row',
    gap: 6,
  },
  favBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  labelEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  labelInput: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: 8,
    fontSize: 13.5,
  },
  storeActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  emptyCard: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.four,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
  },
  locationActivePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: 7,
    borderRadius: Radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  locationActiveText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: Brand.green900,
  },
});
