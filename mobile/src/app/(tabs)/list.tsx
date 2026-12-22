import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';

import { CategoryIcon } from '@/components/category-icon';
import { ListAddBar } from '@/components/list-add-bar';
import { Screen } from '@/components/screen';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { knownItems } from '@/domain/autofill';
import { CATEGORY_META } from '@/domain/categories';
import {
  centsToDollars,
  formatCentsInput,
  parseCentsInput,
} from '@/domain/currencyInput';
import { restockSuggestions } from '@/domain/inventory';
import {
  compareShoppingListAcrossStores,
  formatMinorCurrency,
} from '@/domain/priceIntelligence';
import { groupByCategory, namesOnList, toDraft } from '@/domain/shoppingList';
import {
  AVAILABILITY_STATUS_LABELS,
  estimateItemAvailabilityAtStore,
  recommendStoresForShoppingList,
} from '@/domain/storeAvailability';
import { rankStores } from '@/domain/storePreferences';
import { formatDistanceMiles, normalizeStoreText } from '@/domain/stores';
import {
  findSubstitutionsForItem,
  type RankedSubstitution,
} from '@/domain/substitutions';
import type {
  AvailabilityStatus,
  Category,
  Coordinates,
  DiscoveredStore,
  ShoppingListItem,
  ShoppingSource,
} from '@/domain/types';
import { Brand, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  findBestNearbyStoreMatch,
  requestCurrentLocation,
} from '@/services/stores';
import { useAppStore } from '@/store/AppContext';

const SOURCE_LABEL: Record<ShoppingSource, string> = {
  restock: 'Restock',
  meal: 'Meal',
  manual: 'Added by you',
};

const LABELS = Object.fromEntries(
  Object.entries(CATEGORY_META).map(([k, v]) => [k, v.label]),
) as Record<Category, string>;

export default function ListScreen() {
  const theme = useTheme();
  const {
    state,
    addListItem,
    toggleChecked,
    adjustListQuantity,
    removeListItem,
    clearPurchased,
    acceptSubstitution,
    rejectSubstitution,
    recordAvailabilityObservation,
    saveStore,
  } = useAppStore();

  const [done, setDone] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [selectedStoreKey, setSelectedStoreKey] = useState<string | null>(null);
  const [customStoreName, setCustomStoreName] = useState('');
  const [spendCents, setSpendCents] = useState<number | null>(null);
  const [nearbySuggestion, setNearbySuggestion] = useState<DiscoveredStore | null>(null);
  const [acceptedNearbyStore, setAcceptedNearbyStore] = useState<DiscoveredStore | null>(null);
  const [searchingNearby, setSearchingNearby] = useState(false);
  const originRef = useRef<Coordinates | null>(null);
  const locationTriedRef = useRef(false);
  const [altTarget, setAltTarget] = useState<ShoppingListItem | null>(null);
  const [confirmedAllergens, setConfirmedAllergens] = useState<Record<string, boolean>>({});

  const alternatives: RankedSubstitution[] = useMemo(() => {
    if (!altTarget) return [];
    return findSubstitutionsForItem(altTarget, {
      priceHistory: state.priceHistory,
      purchases: state.purchases,
      mealPlans: state.mealPlans,
      dietary: state.dietary,
      feedback: state.substitutionFeedback,
    });
  }, [
    altTarget,
    state.priceHistory,
    state.purchases,
    state.mealPlans,
    state.dietary,
    state.substitutionFeedback,
  ]);

  const openAlternatives = (item: ShoppingListItem) => {
    setConfirmedAllergens({});
    setAltTarget(item);
  };

  const sections = useMemo(
    () => groupByCategory(state.shoppingList, LABELS),
    [state.shoppingList],
  );
  const onList = useMemo(() => namesOnList(state.shoppingList), [state.shoppingList]);
  const quickAdds = useMemo(
    () => restockSuggestions(state.inventory).filter((s) => !onList.has(s.name.toLowerCase())).slice(0, 4),
    [state.inventory, onList],
  );
  const catalog = useMemo(
    () =>
      knownItems({
        inventory: state.inventory,
        purchases: state.purchases,
        scans: state.scans,
        savedRecipes: state.savedRecipes,
        preferences: state.preferences,
      }),
    [
      state.inventory,
      state.purchases,
      state.scans,
      state.savedRecipes,
      state.preferences,
    ],
  );

  const total = state.shoppingList.length;
  const checked = state.shoppingList.filter((it) => it.checked).length;
  const progress = total === 0 ? 0 : checked / total;
  const rankedSavedStores = useMemo(
    () =>
      rankStores(state.savedStores ?? [], state.shoppingTrips ?? [], {
        prefs: state.storePrefs,
      }),
    [state.savedStores, state.shoppingTrips, state.storePrefs],
  );
  const selectedStore = useMemo(
    () =>
      (state.savedStores ?? []).find((s) => s.selected) ??
      rankedSavedStores[0]?.store ??
      null,
    [state.savedStores, rankedSavedStores],
  );

  const checkoutStoreOptions = useMemo(() => {
    const options: { key: string; storeId?: string; name: string; displayName: string }[] = [];
    const savedNameCounts = new Map<string, number>();
    for (const { store } of rankedSavedStores) {
      const norm = normalizeStoreText(store.name);
      if (norm) savedNameCounts.set(norm, (savedNameCounts.get(norm) ?? 0) + 1);
    }
    const seenNames = new Set<string>();
    for (const { store } of rankedSavedStores) {
      const norm = normalizeStoreText(store.name);
      if (!norm) continue;
      seenNames.add(norm);
      const hasSameNameBranch = (savedNameCounts.get(norm) ?? 0) > 1;
      const qualifier = store.label?.trim() || store.address?.split(',')[0]?.trim();
      const displayName =
        hasSameNameBranch && qualifier ? `${store.name} (${qualifier})` : store.name;
      options.push({ key: `saved:${store.id}`, storeId: store.id, name: store.name, displayName });
    }
    const trips = [...(state.shoppingTrips ?? [])].sort((a, b) =>
      b.shoppedAt.localeCompare(a.shoppedAt),
    );
    let recentCount = 0;
    for (const trip of trips) {
      if (recentCount >= 6) break;
      const norm = normalizeStoreText(trip.storeName);
      if (!norm || seenNames.has(norm)) continue;
      seenNames.add(norm);
      options.push({ key: `recent:${norm}`, name: trip.storeName, displayName: trip.storeName });
      recentCount += 1;
    }
    return options;
  }, [rankedSavedStores, state.shoppingTrips]);

  const basketComparison = useMemo(
    () =>
      compareShoppingListAcrossStores(state.shoppingList, state.priceHistory ?? [], {
        savedStores: state.savedStores,
        primaryStoreId: state.storePrefs?.primaryStoreId,
        strategy: state.storePrefs?.optimizationStrategy ?? 'balanced',
      }),
    [state.shoppingList, state.priceHistory, state.savedStores, state.storePrefs],
  );

  const tripRec = useMemo(
    () =>
      recommendStoresForShoppingList(state.shoppingList, {
        savedStores: state.savedStores ?? [],
        observations: state.availabilityObservations ?? [],
        purchases: state.purchases,
        priceHistory: state.priceHistory ?? [],
        shoppingTrips: state.shoppingTrips ?? [],
        storePrefs: state.storePrefs,
        mealPlans: state.mealPlans,
        dietary: state.dietary,
        substitutionFeedback: state.substitutionFeedback ?? [],
      }),
    [
      state.shoppingList,
      state.savedStores,
      state.availabilityObservations,
      state.purchases,
      state.priceHistory,
      state.shoppingTrips,
      state.storePrefs,
      state.mealPlans,
      state.dietary,
      state.substitutionFeedback,
    ],
  );

  const altItemAvailability = useMemo(() => {
    if (!altTarget || !selectedStore) return null;
    return estimateItemAvailabilityAtStore(
      altTarget.name,
      selectedStore,
      state.availabilityObservations ?? [],
      state.purchases,
    );
  }, [altTarget, selectedStore, state.availabilityObservations, state.purchases]);

  const trimmedCustomStore = customStoreName.trim();
  const normalizedCustomStore = normalizeStoreText(trimmedCustomStore);
  const shouldSearchNearby =
    checkoutOpen &&
    normalizedCustomStore.length >= 2 &&
    !(
      acceptedNearbyStore &&
      normalizeStoreText(acceptedNearbyStore.name) === normalizedCustomStore
    ) &&
    !checkoutStoreOptions.some(
      (o) => normalizeStoreText(o.name) === normalizedCustomStore,
    );

  useEffect(() => {
    if (!shouldSearchNearby) return;

    const controller = new AbortController();

    const timer = setTimeout(() => {
      setSearchingNearby(true);
      void (async () => {
        let origin = originRef.current;
        if (!origin && !locationTriedRef.current) {
          locationTriedRef.current = true;
          const loc = await requestCurrentLocation();
          if (loc.status === 'ok') {
            origin = loc.coords;
            originRef.current = loc.coords;
          }
        }
        if (!origin) {
          const withCoords = (state.savedStores ?? []).find(
            (s) => s.latitude !== undefined && s.longitude !== undefined,
          );
          if (withCoords?.latitude !== undefined && withCoords.longitude !== undefined) {
            origin = { latitude: withCoords.latitude, longitude: withCoords.longitude };
          }
        }
        if (controller.signal.aborted) return;

        const match = await findBestNearbyStoreMatch({
          query: trimmedCustomStore,
          origin,
          radiusMiles: state.storePrefs?.maxDistanceMiles ?? 25,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setNearbySuggestion(match);
        setSearchingNearby(false);
      })();
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    shouldSearchNearby,
    trimmedCustomStore,
    state.savedStores,
    state.storePrefs?.maxDistanceMiles,
  ]);

  const openCheckout = () => {
    setSelectedStoreKey(selectedStore ? `saved:${selectedStore.id}` : null);
    setCustomStoreName('');
    setSpendCents(null);
    setNearbySuggestion(null);
    setAcceptedNearbyStore(null);
    setSearchingNearby(false);
    setCheckoutOpen(true);
  };

  const confirmCheckout = () => {
    const picked = checkoutStoreOptions.find((o) => o.key === selectedStoreKey);
    const storeName = picked?.name ?? acceptedNearbyStore?.name ?? customStoreName.trim();
    const totalSpend = centsToDollars(spendCents);

    let storeId = picked?.storeId;
    if (!picked && acceptedNearbyStore) {
      storeId = saveStore({
        name: acceptedNearbyStore.name,
        address: acceptedNearbyStore.address,
        latitude: acceptedNearbyStore.latitude,
        longitude: acceptedNearbyStore.longitude,
        provider: acceptedNearbyStore.provider,
        providerId: acceptedNearbyStore.providerId,
        selected: true,
      });
    }

    clearPurchased(
      storeName
        ? { storeId, storeName, totalSpend }
        : undefined,
    );
    setCheckoutOpen(false);
    setDone(true);
    setTimeout(() => setDone(false), 2500);
  };

  return (
    <Screen
      header={
        <View style={styles.header}>
          <View style={styles.headerTopRow}>
            <View style={styles.headerTitleWrap}>
              <Text style={[styles.title, { color: theme.text }]}>Shopping List</Text>
              <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                {total === 0
                  ? 'Nothing to buy right now.'
                  : `${total - checked} to get · ${checked} in the cart`}
              </Text>
            </View>
            <Button
              title="Find Stores"
              variant="soft"
              icon="storefront-outline"
              compact
              onPress={() => router.push('/nearby-stores')}
            />
          </View>
          {selectedStore && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Selected store ${selectedStore.name}`}
              onPress={() => router.push('/nearby-stores')}
              style={[
                styles.storePill,
                { backgroundColor: Brand.green100, borderColor: Brand.green500 },
              ]}>
              <Ionicons name="location-outline" size={14} color={Brand.green900} />
              <Text style={styles.storePillText} numberOfLines={1}>
                Shopping at {selectedStore.name}
                {selectedStore.label ? ` (${selectedStore.label})` : ''}
              </Text>
              <Ionicons name="chevron-forward" size={14} color={Brand.green700} />
            </Pressable>
          )}
          {total > 0 && (
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
            </View>
          )}
        </View>
      }
      keyboardShouldPersistTaps="handled">
      <ListAddBar catalog={catalog} onAdd={addListItem} />

      {quickAdds.length > 0 && (
        <View style={styles.quickWrap}>
          <Text style={[styles.quickLabel, { color: theme.textSecondary }]}>
            RUNNING LOW
          </Text>
          <View style={styles.chips}>
            {quickAdds.map((s) => (
              <Pressable
                key={s.name}
                accessibilityRole="button"
                onPress={() =>
                  addListItem(
                    toDraft(
                      s.name,
                      s.category,
                      s.quantity,
                      'restock',
                      s.reason === 'out' ? 'Out of stock' : 'Running low',
                    ),
                  )
                }
                style={styles.chip}>
                <Ionicons name="add" size={13} color={Brand.green700} />
                <Text style={styles.chipText}>{s.name}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}

      {done && (
        <Card style={styles.doneCard}>
          <Ionicons name="checkmark-circle" size={18} color={Brand.green900} />
          <Text style={styles.doneText}>
            Moved into your fridge — nice shopping.
          </Text>
        </Card>
      )}

      {basketComparison.stores.length > 0 && (
        <Card style={styles.priceCard}>
          <View style={styles.priceHeader}>
            <View style={styles.priceTitleRow}>
              <Ionicons name="pricetag-outline" size={16} color={Brand.green700} />
              <Text style={[styles.priceTitle, { color: theme.text }]}>
                Historical basket estimate
              </Text>
            </View>
            {basketComparison.estimatedSavingsCents > 0 && (
              <View style={styles.savingsPill}>
                <Text style={styles.savingsText}>
                  Save ~{formatMinorCurrency(basketComparison.estimatedSavingsCents, basketComparison.currency)}
                </Text>
              </View>
            )}
          </View>

          {(basketComparison.recommendedStore ?? basketComparison.cheapestStore) && (
            <Text style={[styles.priceSub, { color: theme.textSecondary }]}>
              Top pick ({state.storePrefs?.optimizationStrategy ?? 'balanced'}):{' '}
              <Text style={{ fontWeight: '700', color: theme.text }}>
                {(basketComparison.recommendedStore ?? basketComparison.cheapestStore)!.storeName}
              </Text>
              {basketComparison.isPartialComparison
                ? ` · Partial comparison (${(basketComparison.recommendedStore ?? basketComparison.cheapestStore)!.coveragePct}% priced)`
                : ' · Complete basket'}
            </Text>
          )}

          {basketComparison.stores.slice(0, 3).map((s, idx) => (
            <View
              key={s.storeKey}
              style={[
                styles.priceStoreRow,
                idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
              ]}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[styles.priceStoreName, { color: theme.text }]} numberOfLines={1}>
                  {s.storeName}
                  {idx === 0 ? ' · Lowest' : ''}
                </Text>
                <Text style={[styles.priceStoreMeta, { color: theme.textSecondary }]}>
                  {s.pricedItemCount}/{s.totalItemCount} items priced ({s.coveragePct}%) ·{' '}
                  {s.confidence} confidence · last {s.latestObservedAt.slice(0, 10)}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[styles.priceAmount, { color: theme.text }]}>
                  {formatMinorCurrency(s.estimatedKnownCents, s.currency)}
                </Text>
                {s.diffFromCheapestCents !== null && s.diffFromCheapestCents > 0 && (
                  <Text style={styles.priceDiff}>
                    +{formatMinorCurrency(s.diffFromCheapestCents, s.currency)}
                  </Text>
                )}
              </View>
            </View>
          ))}

          <Text style={[styles.priceDisclaimer, { color: theme.textSecondary }]}>
            {basketComparison.disclaimer}
          </Text>
        </Card>
      )}

      {tripRec.recommendedStore && (
        <Card style={styles.priceCard}>
          <View style={styles.priceHeader}>
            <View style={styles.priceTitleRow}>
              <Ionicons name="storefront-outline" size={16} color={Brand.green700} />
              <Text style={[styles.priceTitle, { color: theme.text }]}>
                Recommended store: {tripRec.recommendedStore.store.name}
              </Text>
            </View>
            <Badge
              label={`${Math.round(tripRec.recommendedStore.score * 100)}% fit`}
              tone="green"
            />
          </View>

          <Text style={[styles.priceSub, { color: theme.textSecondary }]}>
            {tripRec.recommendedStore.reason}
          </Text>

          <View style={styles.altBadgesRow}>
            <Badge
              label={`${tripRec.recommendedStore.historicallyAvailableItems.length} historically found`}
              tone="green"
            />
            {tripRec.recommendedStore.uncertainAvailabilityItems.length > 0 && (
              <Badge
                label={`${tripRec.recommendedStore.uncertainAvailabilityItems.length} uncertain`}
                tone="amber"
              />
            )}
            {tripRec.recommendedStore.estimatedBasketCents !== undefined && (
              <Badge
                label={`Est. ${formatMinorCurrency(tripRec.recommendedStore.estimatedBasketCents, tripRec.recommendedStore.priceCurrency)} (${tripRec.recommendedStore.priceCoveragePct}% priced)`}
                tone="neutral"
              />
            )}
          </View>

          {tripRec.recommendedStore.suggestedSubstitutions.length > 0 && (
            <Text style={[styles.priceStoreMeta, { color: theme.textSecondary }]}>
              Suggested swaps:{' '}
              {tripRec.recommendedStore.suggestedSubstitutions
                .map((s) => `${s.forItem} → ${s.replacement}`)
                .join(' · ')}
            </Text>
          )}

          {tripRec.alternativeStores.length > 0 && (
            <Text style={[styles.priceStoreMeta, { color: theme.textSecondary }]}>
              Alternatives:{' '}
              {tripRec.alternativeStores
                .map((a) => `${a.store.name} (${Math.round(a.score * 100)}%)`)
                .join(' · ')}
            </Text>
          )}

          <Text style={[styles.priceDisclaimer, { color: theme.textSecondary }]}>
            {tripRec.disclaimer}
          </Text>
        </Card>
      )}

      {total === 0 ? (
        <Card style={styles.empty}>
          <Ionicons name="cart-outline" size={36} color={theme.textSecondary} />
          <Text style={[styles.emptyTitle, { color: theme.text }]}>Your list is empty</Text>
          <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
            Add items above, restock low staples, or plan a meal.
          </Text>
        </Card>
      ) : (
        sections.map((section) => (
          <View key={section.category}>
            <Text style={[styles.catLabel, { color: theme.textSecondary }]}>
              {section.label.toUpperCase()}
            </Text>
            <Card style={styles.sectionCard}>
              {section.items.map((item, idx) => (
                <ListRow
                  key={item.id}
                  item={item}
                  divider={idx > 0}
                  onToggle={() => toggleChecked(item.id)}
                  onRemove={() => removeListItem(item.id)}
                  onAdjust={(d) => adjustListQuantity(item.id, d)}
                  onFindAlternatives={() => openAlternatives(item)}
                />
              ))}
            </Card>
          </View>
        ))
      )}

      {checked > 0 && (
        <Button
          title={`Mark ${checked} purchased & move to fridge`}
          icon="basket-outline"
          onPress={openCheckout}
        />
      )}

      <Modal
        visible={checkoutOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCheckoutOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setCheckoutOpen(false)}>
          <Pressable
            style={[
              styles.modalCard,
              { backgroundColor: theme.backgroundElement, borderColor: theme.border },
            ]}
            onPress={() => {}}>
            <Text style={[styles.modalTitle, { color: theme.text }]}>
              Complete shopping trip
            </Text>
            <Text style={[styles.modalSub, { color: theme.textSecondary }]}>
              Select which store you visited for these {checked} item{checked === 1 ? '' : 's'}
              {' '}(optional).
            </Text>

            <ScrollView
              style={styles.modalBodyScroll}
              contentContainerStyle={styles.modalBodyContent}
              keyboardShouldPersistTaps="handled">
            <View
              style={[
                styles.storePickerBox,
                { borderColor: theme.border, backgroundColor: theme.background },
              ]}>
              <View style={styles.storePickerHeader}>
                <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>
                  Store
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setCheckoutOpen(false);
                    router.push('/nearby-stores');
                  }}
                  style={styles.addStoreLink}
                  hitSlop={6}>
                  <Ionicons name="add-circle-outline" size={15} color={theme.tint} />
                  <Text style={[styles.addStoreLinkText, { color: theme.tint }]}>Add store</Text>
                </Pressable>
              </View>

              {checkoutStoreOptions.length > 0 ? (
                <View style={styles.modalChips}>
                  {checkoutStoreOptions.map((option) => {
                    const active = selectedStoreKey === option.key;
                    return (
                      <Pressable
                        key={option.key}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        onPress={() => {
                          setSelectedStoreKey(active ? null : option.key);
                          if (!active) {
                            setCustomStoreName('');
                            setAcceptedNearbyStore(null);
                            setNearbySuggestion(null);
                          }
                        }}
                        style={[
                          styles.modalChip,
                          {
                            backgroundColor: active ? Brand.green900 : theme.backgroundElement,
                            borderColor: active ? Brand.green900 : theme.border,
                          },
                        ]}>
                        <Text
                          style={[
                            styles.modalChipText,
                            { color: active ? '#FFFFFF' : theme.text },
                          ]}>
                          {option.displayName}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <Text style={[styles.storePickerEmpty, { color: theme.textSecondary }]}>
                  No saved stores yet — tap Add store or type a store name below.
                </Text>
              )}
            </View>

            <View style={styles.fieldGroup}>
              <TextInput
                value={customStoreName}
                onChangeText={(v) => {
                  setCustomStoreName(v);
                  setNearbySuggestion(null);
                  setSearchingNearby(false);
                  if (v.trim()) setSelectedStoreKey(null);
                  if (
                    acceptedNearbyStore &&
                    normalizeStoreText(acceptedNearbyStore.name) !== normalizeStoreText(v)
                  ) {
                    setAcceptedNearbyStore(null);
                  }
                }}
                placeholder={
                  checkoutStoreOptions.length > 0
                    ? 'Or type another store name (optional)'
                    : 'Type a store name (optional)'
                }
                placeholderTextColor={theme.textSecondary}
                style={[
                  styles.modalInput,
                  { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
                ]}
              />

              {acceptedNearbyStore ? (
                <View style={styles.matchedStorePill}>
                  <Ionicons name="location" size={14} color={Brand.green900} />
                  <Text style={styles.matchedStoreText} numberOfLines={1}>
                    {acceptedNearbyStore.name}
                    {acceptedNearbyStore.address ? ` · ${acceptedNearbyStore.address}` : ''}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Clear matched store"
                    onPress={() => {
                      setAcceptedNearbyStore(null);
                      setCustomStoreName('');
                    }}
                    hitSlop={6}>
                    <Ionicons name="close-circle" size={16} color={Brand.green700} />
                  </Pressable>
                </View>
              ) : shouldSearchNearby && searchingNearby ? (
                <View style={styles.autofillStatusRow}>
                  <ActivityIndicator size="small" color={Brand.green700} />
                  <Text style={[styles.autofillStatusText, { color: theme.textSecondary }]}>
                    Checking nearby stores…
                  </Text>
                </View>
              ) : shouldSearchNearby && nearbySuggestion ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Use nearby store ${nearbySuggestion.name}`}
                  onPress={() => {
                    setCustomStoreName(nearbySuggestion.name);
                    setAcceptedNearbyStore(nearbySuggestion);
                    setNearbySuggestion(null);
                    setSelectedStoreKey(null);
                  }}
                  style={[
                    styles.autofillCard,
                    { backgroundColor: theme.background, borderColor: Brand.green500 },
                  ]}>
                  <Ionicons name="storefront-outline" size={16} color={Brand.green700} />
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={[styles.autofillName, { color: theme.text }]} numberOfLines={1}>
                      {nearbySuggestion.name}
                    </Text>
                    {(nearbySuggestion.address || nearbySuggestion.distanceMiles !== null) && (
                      <Text
                        style={[styles.autofillMeta, { color: theme.textSecondary }]}
                        numberOfLines={1}>
                        {[
                          nearbySuggestion.distanceMiles !== null
                            ? formatDistanceMiles(nearbySuggestion.distanceMiles)
                            : '',
                          nearbySuggestion.address ?? '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    )}
                  </View>
                  <View style={styles.autofillUsePill}>
                    <Text style={styles.autofillUseText}>Use</Text>
                  </View>
                </Pressable>
              ) : null}
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>
                Total spending (optional)
              </Text>
              <View
                style={[
                  styles.spendInputWrap,
                  { borderColor: theme.border, backgroundColor: theme.background },
                ]}>
                <Text
                  style={[
                    styles.spendPrefix,
                    { color: spendCents !== null ? theme.text : theme.textSecondary },
                  ]}>
                  $
                </Text>
                <TextInput
                  value={formatCentsInput(spendCents)}
                  onChangeText={(text) => setSpendCents(parseCentsInput(text))}
                  keyboardType="number-pad"
                  placeholder="0.00"
                  placeholderTextColor={theme.textSecondary}
                  accessibilityLabel="Total spending"
                  style={[styles.spendInput, { color: theme.text }]}
                />
              </View>
            </View>
            </ScrollView>

            <View style={styles.modalActions}>
              <Button
                title="Cancel"
                variant="ghost"
                compact
                onPress={() => setCheckoutOpen(false)}
              />
              <Button
                title="Confirm purchase"
                icon="checkmark-outline"
                compact
                onPress={confirmCheckout}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={altTarget !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setAltTarget(null)}>
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.altModalCard,
              { backgroundColor: theme.card, borderColor: theme.border },
            ]}>
            <View style={styles.priceHeader}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalTitle, { color: theme.text }]}>
                  Find Alternatives
                </Text>
                {altTarget && (
                  <Text style={[styles.modalSub, { color: theme.textSecondary }]}>
                    For {altTarget.name} (qty {altTarget.quantity}) · offline suggestions
                  </Text>
                )}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close alternatives"
                onPress={() => setAltTarget(null)}
                hitSlop={8}>
                <Ionicons name="close" size={22} color={theme.textSecondary} />
              </Pressable>
            </View>

            <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 10 }}>
              {altTarget && selectedStore && (
                <View style={[styles.altCard, { borderColor: theme.border }]}>
                  <View style={styles.altTopRow}>
                    <Text style={[styles.altMeta, { color: theme.text }]}>
                      Availability at {selectedStore.name}
                    </Text>
                    {altItemAvailability && (
                      <Badge
                        label={altItemAvailability.label}
                        tone={
                          altItemAvailability.label === 'Frequently found here' ||
                          altItemAvailability.label === 'Previously purchased here'
                            ? 'green'
                            : altItemAvailability.label === 'Recently reported unavailable'
                              ? 'amber'
                              : 'neutral'
                        }
                      />
                    )}
                  </View>
                  <View style={styles.modalChips}>
                    {(
                      [
                        'purchased',
                        'available_not_purchased',
                        'out_of_stock',
                        'could_not_find',
                        'skipped',
                        'unknown',
                      ] as AvailabilityStatus[]
                    ).map((status) => (
                      <Pressable
                        key={status}
                        accessibilityRole="button"
                        onPress={() =>
                          recordAvailabilityObservation({
                            storeId: selectedStore.id,
                            storeName: selectedStore.name,
                            itemName: altTarget.name,
                            status,
                          })
                        }
                        style={[styles.modalChip, { borderColor: theme.border }]}>
                        <Text style={[styles.modalChipText, { color: theme.text }]}>
                          {AVAILABILITY_STATUS_LABELS[status]}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}

              {alternatives.length === 0 ? (
                <Text style={[styles.modalSub, { color: theme.textSecondary }]}>
                  No offline alternatives matched this item under your current dietary preferences.
                </Text>
              ) : (
                alternatives.map((alt) => {
                  const needsCheck = alt.requiresAllergenConfirmation;
                  const checkedOk = !needsCheck || Boolean(confirmedAllergens[alt.id]);
                  return (
                    <View
                      key={alt.id}
                      style={[styles.altCard, { borderColor: theme.border }]}>
                      <View style={styles.altTopRow}>
                        <Text style={[styles.altName, { color: theme.text }]}>
                          {alt.replacementName}
                        </Text>
                        <Badge
                          label={alt.tierLabel}
                          tone={
                            alt.tier === 'same-product-different-size' ||
                            alt.tier === 'equivalent-brand'
                              ? 'green'
                              : 'neutral'
                          }
                        />
                      </View>

                      <View style={styles.altMetaRow}>
                        <Text style={[styles.altMeta, { color: theme.text }]}>
                          Qty:{' '}
                          {alt.suggestedQuantity !== null
                            ? `${alt.suggestedQuantity} (${alt.ratioNote})`
                            : alt.ratioNote}
                        </Text>
                      </View>

                      <Text style={[styles.altDesc, { color: theme.textSecondary }]}>
                        {alt.reason} · Texture: {alt.textureDiff}
                      </Text>

                      <View style={styles.altBadgesRow}>
                        <Badge
                          label={`${alt.confidence} confidence`}
                          tone={alt.confidence === 'high' ? 'green' : alt.confidence === 'medium' ? 'amber' : 'neutral'}
                        />
                        {alt.purchasedBefore && (
                          <Badge label="Purchased before" tone="green" />
                        )}
                        {alt.historicalPriceCents !== undefined && (
                          <Badge
                            label={`Last ~${formatMinorCurrency(alt.historicalPriceCents, alt.historicalCurrency)}`}
                            tone="neutral"
                          />
                        )}
                      </View>

                      {alt.contextWarning && (
                        <Text style={styles.altWarn}>{alt.contextWarning}</Text>
                      )}

                      <Text style={[styles.altAllergen, { color: theme.textSecondary }]}>
                        {alt.allergenNotice}
                      </Text>

                      {needsCheck && (
                        <Pressable
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: Boolean(confirmedAllergens[alt.id]) }}
                          onPress={() =>
                            setConfirmedAllergens((prev) => ({
                              ...prev,
                              [alt.id]: !prev[alt.id],
                            }))
                          }
                          style={styles.allergenCheckRow}>
                          <View
                            style={[
                              styles.allergenBox,
                              confirmedAllergens[alt.id] && styles.allergenBoxChecked,
                            ]}>
                            {confirmedAllergens[alt.id] && (
                              <Ionicons name="checkmark" size={12} color="#FFFFFF" />
                            )}
                          </View>
                          <Text style={[styles.allergenCheckText, { color: theme.text }]}>
                            I will verify package allergens before buying
                          </Text>
                        </Pressable>
                      )}

                      <View style={styles.altActions}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => {
                            if (!altTarget) return;
                            rejectSubstitution({
                              originalName: altTarget.name,
                              replacementName: alt.replacementName,
                            });
                          }}
                          style={[styles.rejectBtn, { borderColor: theme.border }]}>
                          <Text style={[styles.rejectBtnText, { color: theme.textSecondary }]}>
                            Reject
                          </Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          disabled={!checkedOk}
                          onPress={() => {
                            if (!altTarget || !checkedOk) return;
                            acceptSubstitution({
                              itemId: altTarget.id,
                              originalName: altTarget.name,
                              replacementName: alt.replacementName,
                              newQuantity:
                                alt.suggestedQuantity !== null
                                  ? Math.max(1, Math.round(alt.suggestedQuantity))
                                  : undefined,
                            });
                            setAltTarget(null);
                          }}
                          style={[
                            styles.acceptBtn,
                            !checkedOk && { opacity: 0.45 },
                          ]}>
                          <Text style={styles.acceptBtnText}>Use alternative</Text>
                        </Pressable>
                      </View>
                    </View>
                  );
                })
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

function ListRow({
  item,
  divider,
  onToggle,
  onRemove,
  onAdjust,
  onFindAlternatives,
}: {
  item: ShoppingListItem;
  divider: boolean;
  onToggle: () => void;
  onRemove: () => void;
  onAdjust: (delta: number) => void;
  onFindAlternatives: () => void;
}) {
  const theme = useTheme();
  const reason = item.reason ?? SOURCE_LABEL[item.source];

  return (
    <ReanimatedSwipeable
      friction={2}
      rightThreshold={40}
      renderRightActions={() => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${item.name}`}
          onPress={onRemove}
          style={styles.swipeDelete}>
          <Ionicons name="trash-outline" size={20} color="#FFFFFF" />
        </Pressable>
      )}>
      <View
        style={[
          styles.row,
          { backgroundColor: theme.card },
          divider && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
        ]}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: item.checked }}
          accessibilityLabel={`Mark ${item.name}`}
          onPress={onToggle}
          style={[styles.check, item.checked && styles.checkActive]}
          hitSlop={4}>
          {item.checked && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
        </Pressable>
        <CategoryIcon category={item.category} size={36} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Find alternatives for ${item.name}`}
          onPress={onFindAlternatives}
          style={styles.rowText}>
          <Text
            style={[
              styles.itemName,
              { color: theme.text },
              item.checked && styles.itemDone,
            ]}>
            {item.name}
          </Text>
          <Text style={[styles.itemReason, { color: theme.textSecondary }]}>
            {reason}
            {!item.checked ? ' · Tap for alternatives' : ''}
          </Text>
        </Pressable>
        <View style={styles.qtyGroup}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Decrease ${item.name}`}
            onPress={() => onAdjust(-1)}
            style={styles.stepBtn}>
            <Ionicons name="remove" size={14} color={Brand.green700} />
          </Pressable>
          <Text style={[styles.qty, { color: theme.text }]}>
            {item.quantity}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Increase ${item.name}`}
            onPress={() => onAdjust(1)}
            style={styles.stepBtn}>
            <Ionicons name="add" size={14} color={Brand.green700} />
          </Pressable>
        </View>
      </View>
    </ReanimatedSwipeable>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
    gap: 6,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  headerTitleWrap: {
    flex: 1,
    gap: 2,
  },
  storePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  storePillText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Brand.green900,
    maxWidth: 260,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  subtitle: {
    fontSize: 14,
  },
  progressTrack: {
    height: 5,
    borderRadius: 3,
    backgroundColor: '#E4EAE2',
    overflow: 'hidden',
    marginTop: Spacing.two,
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: Brand.green500,
  },
  quickWrap: {
    gap: Spacing.two,
  },
  quickLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    paddingHorizontal: Spacing.one,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: '#D8DFD8',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  chipText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Brand.green700,
  },
  doneCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    backgroundColor: Brand.green100,
    borderColor: Brand.green300,
    paddingVertical: Spacing.two + 2,
  },
  doneText: {
    fontSize: 14,
    fontWeight: '600',
    color: Brand.green900,
    flex: 1,
  },
  empty: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.five,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  emptySub: {
    fontSize: 14,
    textAlign: 'center',
  },
  catLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    paddingHorizontal: Spacing.one,
    marginBottom: Spacing.two,
    marginTop: Spacing.one,
  },
  sectionCard: {
    padding: 0,
    overflow: 'hidden',
    marginBottom: Spacing.two,
  },
  swipeDelete: {
    backgroundColor: Brand.red,
    alignItems: 'center',
    justifyContent: 'center',
    width: 72,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
  },
  check: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: '#C8CBC4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkActive: {
    backgroundColor: Brand.green700,
    borderColor: Brand.green700,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  itemName: {
    fontSize: 15,
    fontWeight: '600',
  },
  itemDone: {
    textDecorationLine: 'line-through',
    opacity: 0.5,
  },
  itemReason: {
    fontSize: 12.5,
  },
  qtyGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  stepBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: Brand.green100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qty: {
    fontSize: 13,
    fontWeight: '700',
    minWidth: 40,
    textAlign: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: Spacing.four,
  },
  modalCard: {
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.four,
    gap: Spacing.three,
    maxHeight: '85%',
  },
  modalBodyScroll: {
    flexShrink: 1,
  },
  modalBodyContent: {
    gap: Spacing.three,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  modalSub: {
    fontSize: 13.5,
    lineHeight: 19,
  },
  modalChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  modalChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  modalChipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  modalInput: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.three,
    paddingVertical: 10,
    fontSize: 14.5,
  },
  storePickerBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.sm,
    padding: Spacing.two + 4,
    gap: Spacing.two,
  },
  storePickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  addStoreLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  addStoreLinkText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: Brand.green700,
  },
  storePickerEmpty: {
    fontSize: 13,
    lineHeight: 18,
  },
  autofillStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 2,
  },
  autofillStatusText: {
    fontSize: 12,
  },
  autofillCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  autofillName: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  autofillMeta: {
    fontSize: 11.5,
  },
  autofillUsePill: {
    backgroundColor: Brand.green100,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  autofillUseText: {
    fontSize: 12,
    fontWeight: '700',
    color: Brand.green900,
  },
  matchedStorePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Brand.green100,
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  matchedStoreText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: Brand.green900,
  },
  spendInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.three,
  },
  spendPrefix: {
    fontSize: 15,
    fontWeight: '700',
    marginRight: 4,
  },
  spendInput: {
    flex: 1,
    paddingVertical: 10,
    fontSize: 15,
    fontVariant: ['tabular-nums'],
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.two,
  },
  priceCard: { padding: Spacing.three, gap: 8 },
  priceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  priceTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  priceTitle: { fontSize: 14, fontWeight: '800' },
  savingsPill: {
    backgroundColor: Brand.green100,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  savingsText: { fontSize: 11.5, fontWeight: '700', color: Brand.green700 },
  priceSub: { fontSize: 12.5, lineHeight: 17 },
  priceStoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    gap: 8,
  },
  priceStoreName: { fontSize: 13.5, fontWeight: '700' },
  priceStoreMeta: { fontSize: 11.5 },
  priceAmount: { fontSize: 14.5, fontWeight: '800' },
  priceDiff: { fontSize: 11.5, fontWeight: '600', color: Brand.amber },
  priceDisclaimer: { fontSize: 11, fontStyle: 'italic', marginTop: 2 },
  altModalCard: {
    width: '100%',
    maxWidth: 460,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  altCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.md,
    padding: Spacing.three,
    gap: 6,
  },
  altTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  altName: { fontSize: 15, fontWeight: '800', flex: 1 },
  altMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  altMeta: { fontSize: 12.5, fontWeight: '600' },
  altDesc: { fontSize: 12.5, lineHeight: 17 },
  altBadgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  altWarn: { fontSize: 12, fontWeight: '600', color: Brand.amber },
  altAllergen: { fontSize: 11, fontStyle: 'italic' },
  allergenCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  allergenBox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: Brand.green700,
    alignItems: 'center',
    justifyContent: 'center',
  },
  allergenBoxChecked: {
    backgroundColor: Brand.green700,
  },
  allergenCheckText: { fontSize: 12, fontWeight: '600', flex: 1 },
  altActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 2,
  },
  rejectBtn: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  rejectBtnText: { fontSize: 12.5, fontWeight: '600' },
  acceptBtn: {
    backgroundColor: Brand.green700,
    borderRadius: Radius.sm,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  acceptBtnText: { fontSize: 12.5, fontWeight: '700', color: '#FFFFFF' },
});
