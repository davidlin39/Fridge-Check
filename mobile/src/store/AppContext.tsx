/**
 * Central app store: useReducer + context, hydrated from Supabase with an
 * AsyncStorage cache for offline/fast startup.
 *
 * Persistence model: after remote hydration, every collection is replayed to
 * Supabase on change (debounced) — upsert everything local, delete remote
 * rows that disappeared. That keeps merges, edits, and deletes uniformly
 * covered and self-heals after network failures. Purchases additionally go
 * through the `record_purchases` RPC so a checkout is transactional and
 * idempotent server-side.
 */

import * as Crypto from 'expo-crypto';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Brand } from '@/constants/theme';

import {
  SEED_INVENTORY,
  SEED_PURCHASES,
  SEED_SCANS,
  SEED_SHOPPING_LIST,
} from '@/data/mock';
import { defaultLocationFor } from '@/domain/categories';
import {
  addInventoryItem,
  adjustQuantity,
  removeInventoryItem,
  updateInventoryItem,
  type InventoryDraft,
} from '@/domain/inventory';
import type {
  AvailabilityObservation,
  AvailabilityStatus,
  DetectedItem,
  DietaryPrefs,
  InventoryEvent,
  InventoryItem,
  Meal,
  MealConsumption,
  MealPlan,
  PredictionPrefs,
  PredictionSnapshot,
  PriceHistoryEntry,
  Purchase,
  ReceiptCurrency,
  ScanRecord,
  ShoppingTrip,
  StorePreferences,
} from '@/domain/types';
import {
  applyDeductions,
  consumptionFor,
  createPlan,
  generatePlanList,
  planDeductions,
  planForWeek,
  regenerateList,
  removeEntry,
  setEntryServings,
  setEntryTime,
  upsertEntry,
  type Deduction,
} from '@/domain/planner';
import {
  DEFAULT_PERSONALIZATION,
  normalizeIngredient,
  restockRecommendations,
} from '@/domain/personalization';
import {
  deriveEvents,
  plannedNotifications,
  predictIngredients,
  resolveSnapshots,
  snapshotsToRecord,
  capSnapshots,
} from '@/domain/predictions';
import { syncNotifications } from '@/lib/notifications';
import { toMinorUnits } from '@/domain/priceIntelligence';
import { recordSubstitutionDecision } from '@/domain/substitutions';
import { detectionsToDrafts } from '@/domain/scan';
import {
  adjustListQuantity,
  clearChecked,
  mergeAllIntoList,
  mergeIntoList,
  removeListItem,
  toggleListItem,
  type ListDraft,
} from '@/domain/shoppingList';
import {
  buildShoppingTrip,
  DEFAULT_STORE_PREFS,
} from '@/domain/storePreferences';
import {
  findDuplicateManualPurchase,
  isDuplicateReceipt,
  learnAbbreviationMapping,
} from '@/domain/receiptParser';
import {
  isSameStore,
  mergeOfflineSavedStores,
  normalizeSavedStoresSelection,
  selectSavedStore,
  setSavedStoreLabel,
  toggleFavoriteSavedStore,
  upsertSavedStore,
  type SaveStoreDraft,
} from '@/domain/stores';
import { preserveSavedStoresOnReset, type AppState } from '@/lib/app-state';
import {
  emptyState,
  isEmptyState,
  legacyStateExists,
  markMigrationDone,
  readCache,
  readLegacyState,
  writeCache,
} from '@/lib/local-state';
import {
  emptyRemoteIds,
  importLegacyState,
  loadRemoteState,
  newBatchId,
  pushCollection,
  pushDietary,
  pushPredictionPrefs,
  pushStorePrefs,
  recordCookedMeal,
  recordPurchaseBatch,
  remoteIdsFromState,
  type RemoteIds,
} from '@/lib/sync';
import { useAuth } from '@/store/AuthContext';

const genId = () => Crypto.randomUUID();

export type { AppState } from '@/lib/app-state';

type Action =
  | { type: 'state/hydrate'; state: AppState }
  | { type: 'state/resetDemo'; state: AppState }
  | { type: 'inventory/add'; draft: InventoryDraft }
  | { type: 'inventory/addMany'; drafts: InventoryDraft[] }
  | { type: 'inventory/update'; id: string; patch: Partial<Omit<InventoryItem, 'id'>> }
  | { type: 'inventory/remove'; id: string }
  | { type: 'inventory/adjust'; id: string; delta: number }
  /** Quantity → 0, recorded as 'discarded' (waste) rather than 'removed'. */
  | { type: 'inventory/discard'; id: string }
  | { type: 'events/record'; events: InventoryEvent[] }
  | { type: 'predPrefs/set'; prefs: PredictionPrefs }
  | { type: 'snapshots/append'; snapshots: PredictionSnapshot[] }
  | { type: 'snapshots/resolve'; snapshots: PredictionSnapshot[] }
  | { type: 'list/add'; draft: ListDraft }
  | { type: 'list/addMany'; drafts: ListDraft[] }
  | { type: 'list/toggle'; id: string }
  | { type: 'list/adjust'; id: string; delta: number }
  | { type: 'list/remove'; id: string }
  | { type: 'list/clearChecked'; purchases: Purchase[] }
  | {
      type: 'scan/record';
      source: ScanRecord['source'];
      detections: DetectedItem[];
      imageUri?: string;
    }
  | { type: 'recipes/save'; meal: Meal }
  | { type: 'recipes/remove'; id: string }
  | {
      type: 'prefs/upsert';
      patch: {
        normalizedName: string;
        displayName: string;
        preference?: 'always' | 'never';
        preferredQuantity?: number;
        dismissedUntil?: string | null;
      };
    }
  | { type: 'prefs/remove'; normalizedName: string }
  | { type: 'plans/set'; plan: MealPlan }
  /** Replaces generated (non-manual, unchecked) list rows with fresh drafts. */
  | { type: 'list/regenerate'; drafts: ListDraft[] }
  | {
      type: 'meal/cook';
      consumption: MealConsumption;
      deductions: Deduction[];
    }
  | { type: 'dietary/set'; prefs: DietaryPrefs }
  | { type: 'stores/save'; draft: SaveStoreDraft }
  | { type: 'stores/select'; id: string }
  | { type: 'stores/favorite'; id: string }
  | { type: 'stores/label'; id: string; label: string }
  | { type: 'stores/remove'; id: string }
  | { type: 'stores/setPrimary'; id: string | null }
  | { type: 'trips/add'; trip: ShoppingTrip }
  | { type: 'trips/clear' }
  | { type: 'storePrefs/set'; prefs: StorePreferences }
  | {
      type: 'receipt/import';
      batchId: string;
      fingerprint: string;
      storeId?: string;
      storeName?: string;
      shoppedAt: string;
      totalSpend?: number;
      currency: ReceiptCurrency;
      items: {
        rawName: string;
        name: string;
        category: InventoryItem['category'];
        quantity: number;
        unitPrice?: number;
      }[];
      allowDuplicate?: boolean;
    }
  | {
      type: 'price/record';
      entry: PriceHistoryEntry;
    }
  | {
      type: 'substitution/accept';
      itemId: string;
      originalName: string;
      replacementName: string;
      newQuantity?: number;
      feedbackId: string;
    }
  | {
      type: 'substitution/reject';
      originalName: string;
      replacementName: string;
      feedbackId: string;
    }
  | {
      type: 'availability/record';
      observation: AvailabilityObservation;
    };

/**
 * Builds an inventory event. `sourceId` defaults to the event id so the
 * (user, kind, source_id, name) dedupe index never collides for sourceless
 * events like corrections.
 */
function makeEvent(
  item: { name: string },
  kind: InventoryEvent['kind'],
  quantity?: number,
  sourceId?: string,
): InventoryEvent {
  const id = genId();
  return {
    id,
    key: normalizeIngredient(item.name),
    name: item.name,
    kind,
    quantity,
    sourceId: sourceId ?? id,
    at: new Date().toISOString(),
  };
}

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'state/hydrate':
      return {
        ...action.state,
        savedStores: normalizeSavedStoresSelection(action.state.savedStores ?? []),
        shoppingTrips: action.state.shoppingTrips ?? [],
        storePrefs: action.state.storePrefs ?? { ...DEFAULT_STORE_PREFS },
        // Preserve local-only receipt/price history when remote state does not carry them.
        receiptAbbrevMap:
          action.state.receiptAbbrevMap && Object.keys(action.state.receiptAbbrevMap).length > 0
            ? action.state.receiptAbbrevMap
            : state.receiptAbbrevMap ?? {},
        priceHistory:
          action.state.priceHistory && action.state.priceHistory.length > 0
            ? action.state.priceHistory
            : state.priceHistory ?? [],
        substitutionFeedback:
          action.state.substitutionFeedback && action.state.substitutionFeedback.length > 0
            ? action.state.substitutionFeedback
            : state.substitutionFeedback ?? [],
        availabilityObservations:
          action.state.availabilityObservations &&
          action.state.availabilityObservations.length > 0
            ? action.state.availabilityObservations
            : state.availabilityObservations ?? [],
        importedReceiptFingerprints:
          action.state.importedReceiptFingerprints &&
          action.state.importedReceiptFingerprints.length > 0
            ? action.state.importedReceiptFingerprints
            : state.importedReceiptFingerprints ?? [],
      };
    case 'state/resetDemo':
      return preserveSavedStoresOnReset(state, action.state);
    case 'inventory/add': {
      const inventory = addInventoryItem(state.inventory, action.draft, genId);
      // A manual add restocks without a purchase record → a positive
      // correction so the prediction engine sees the replenishment.
      const ev = makeEvent(action.draft, 'correction', action.draft.quantity);
      return { ...state, inventory, inventoryEvents: [...state.inventoryEvents, ev] };
    }
    case 'inventory/addMany': {
      // Scan-driven adds — 'observed' events already cover them (see
      // 'scan/record'); no correction noise.
      let inventory = state.inventory;
      for (const draft of action.drafts) {
        inventory = addInventoryItem(inventory, draft, genId);
      }
      return { ...state, inventory };
    }
    case 'inventory/update': {
      const prev = state.inventory.find((it) => it.id === action.id);
      const inventory = updateInventoryItem(state.inventory, action.id, action.patch);
      const events =
        prev && action.patch.quantity !== undefined && action.patch.quantity !== prev.quantity
          ? [
              ...state.inventoryEvents,
              makeEvent(prev, 'correction', Math.abs(action.patch.quantity - prev.quantity)),
            ]
          : state.inventoryEvents;
      return { ...state, inventory, inventoryEvents: events };
    }
    case 'inventory/remove': {
      const item = state.inventory.find((it) => it.id === action.id);
      if (!item) return state;
      return {
        ...state,
        inventory: removeInventoryItem(state.inventory, action.id),
        inventoryEvents: [
          ...state.inventoryEvents,
          makeEvent(item, 'removed', item.quantity),
        ],
      };
    }
    case 'inventory/adjust': {
      const item = state.inventory.find((it) => it.id === action.id);
      if (!item) return state;
      return {
        ...state,
        inventory: adjustQuantity(state.inventory, action.id, action.delta),
        inventoryEvents: [
          ...state.inventoryEvents,
          makeEvent(item, 'correction', Math.abs(action.delta)),
        ],
      };
    }
    case 'inventory/discard': {
      const item = state.inventory.find((it) => it.id === action.id);
      if (!item) return state;
      return {
        ...state,
        inventory: state.inventory.map((it) =>
          it.id === action.id ? { ...it, quantity: 0 } : it,
        ),
        inventoryEvents: [
          ...state.inventoryEvents,
          makeEvent(item, 'discarded', item.quantity),
        ],
      };
    }
    case 'events/record':
      return { ...state, inventoryEvents: [...state.inventoryEvents, ...action.events] };
    case 'predPrefs/set':
      return { ...state, predictionPrefs: action.prefs };
    case 'snapshots/append':
      return {
        ...state,
        predictionSnapshots: capSnapshots([...state.predictionSnapshots, ...action.snapshots]),
      };
    case 'snapshots/resolve': {
      const byId = new Map(action.snapshots.map((s) => [s.id, s]));
      return {
        ...state,
        predictionSnapshots: state.predictionSnapshots.map((s) => byId.get(s.id) ?? s),
      };
    }
    case 'list/add':
      return { ...state, shoppingList: mergeIntoList(state.shoppingList, action.draft, genId).list };
    case 'list/addMany':
      return {
        ...state,
        shoppingList: mergeAllIntoList(state.shoppingList, action.drafts, genId).list,
      };
    case 'list/toggle':
      return { ...state, shoppingList: toggleListItem(state.shoppingList, action.id) };
    case 'list/adjust':
      return { ...state, shoppingList: adjustListQuantity(state.shoppingList, action.id, action.delta) };
    case 'list/remove':
      return { ...state, shoppingList: removeListItem(state.shoppingList, action.id) };
    case 'list/clearChecked': {
      const { remaining } = clearChecked(state.shoppingList);
      let inventory = state.inventory;
      const events = [...state.inventoryEvents];
      for (const p of action.purchases) {
        inventory = addInventoryItem(
          inventory,
          {
            name: p.name,
            category: p.category,
            quantity: p.quantity,
            location: defaultLocationFor(p.category),
            staple: false,
          },
          genId,
        );
        // sourceId matches the derived purchase event so dedupe holds.
        events.push(
          makeEvent(p, 'purchased', p.quantity, `${p.batchId ?? 'single'}:${p.id}`),
        );
      }
      return {
        ...state,
        inventory,
        shoppingList: remaining,
        purchases: [...state.purchases, ...action.purchases],
        inventoryEvents: events,
      };
    }
    case 'scan/record': {
      const scanId = genId();
      return {
        ...state,
        scans: [
          {
            id: scanId,
            createdAt: new Date().toISOString(),
            source: action.source,
            imageUri: action.imageUri,
            detections: action.detections,
          },
          ...state.scans,
        ],
        inventoryEvents: [
          ...state.inventoryEvents,
          ...action.detections.map((d) =>
            makeEvent(d, 'observed', d.quantity ?? undefined, `${scanId}:${normalizeIngredient(d.name)}`),
          ),
        ],
      };
    }
    case 'recipes/save':
      if (state.savedRecipes.some((m) => m.name.toLowerCase() === action.meal.name.toLowerCase())) {
        return state;
      }
      return { ...state, savedRecipes: [...state.savedRecipes, action.meal] };
    case 'recipes/remove':
      return { ...state, savedRecipes: state.savedRecipes.filter((m) => m.id !== action.id) };
    case 'prefs/upsert': {
      const { patch } = action;
      const now = new Date().toISOString();
      const existing = state.preferences.find(
        (p) => p.normalizedName === patch.normalizedName,
      );
      if (existing) {
        return {
          ...state,
          preferences: state.preferences.map((p) =>
            p.id === existing.id
              ? {
                  ...p,
                  ...patch,
                  dismissedUntil:
                    patch.dismissedUntil === null ? undefined : patch.dismissedUntil ?? p.dismissedUntil,
                  updatedAt: now,
                }
              : p,
          ),
        };
      }
      return {
        ...state,
        preferences: [
          ...state.preferences,
          {
            id: genId(),
            normalizedName: patch.normalizedName,
            displayName: patch.displayName,
            preference: patch.preference,
            preferredQuantity: patch.preferredQuantity,
            dismissedUntil: patch.dismissedUntil ?? undefined,
            createdAt: now,
            updatedAt: now,
          },
        ],
      };
    }
    case 'prefs/remove':
      return {
        ...state,
        preferences: state.preferences.filter(
          (p) => p.normalizedName !== action.normalizedName,
        ),
      };
    case 'plans/set': {
      const exists = state.mealPlans.some((p) => p.id === action.plan.id);
      return {
        ...state,
        mealPlans: exists
          ? state.mealPlans.map((p) => (p.id === action.plan.id ? action.plan : p))
          : [...state.mealPlans, action.plan],
      };
    }
    case 'list/regenerate': {
      const { keep } = regenerateList(state.shoppingList, action.drafts);
      return {
        ...state,
        shoppingList: mergeAllIntoList(keep, action.drafts, genId).list,
      };
    }
    case 'meal/cook': {
      const { consumption, deductions } = action;
      // Idempotent client-side too: a batchId already recorded is a no-op.
      if (state.consumptions.some((c) => c.batchId === consumption.batchId)) {
        return state;
      }
      return {
        ...state,
        inventory: applyDeductions(state.inventory, deductions),
        consumptions: [...state.consumptions, consumption],
        inventoryEvents: [
          ...state.inventoryEvents,
          // Stored consumed events carry the *ingredient* key so they match
          // the derived events exactly — a cook is never counted twice.
          ...consumption.ingredients
            .filter((ing) => !ing.optional)
            .map((ing) =>
              makeEvent(ing, 'consumed', ing.quantity, `${consumption.batchId}:${normalizeIngredient(ing.name)}`),
            ),
        ],
        mealPlans: state.mealPlans.map((p) => ({
          ...p,
          entries: p.entries.map((e) =>
            e.id === consumption.entryId ? { ...e, cookedAt: consumption.cookedAt } : e,
          ),
        })),
      };
    }
    case 'dietary/set':
      return { ...state, dietary: action.prefs };
    case 'stores/save':
      return {
        ...state,
        savedStores: upsertSavedStore(state.savedStores ?? [], action.draft, genId),
      };
    case 'stores/select':
      return {
        ...state,
        savedStores: selectSavedStore(state.savedStores ?? [], action.id),
      };
    case 'stores/favorite':
      return {
        ...state,
        savedStores: toggleFavoriteSavedStore(state.savedStores ?? [], action.id),
      };
    case 'stores/label':
      return {
        ...state,
        savedStores: setSavedStoreLabel(state.savedStores ?? [], action.id, action.label),
      };
    case 'stores/remove': {
      const nextStores = (state.savedStores ?? []).filter((s) => s.id !== action.id);
      const nextPrefs =
        state.storePrefs?.primaryStoreId === action.id
          ? { ...state.storePrefs, primaryStoreId: undefined }
          : state.storePrefs;
      // Clear deleted storeId references so subsequent trip/availability syncs never hit FK errors.
      const nextTrips = (state.shoppingTrips ?? []).map((t) =>
        t.storeId === action.id ? { ...t, storeId: undefined } : t,
      );
      const nextPurchases = state.purchases.map((p) =>
        p.storeId === action.id ? { ...p, storeId: undefined } : p,
      );
      const nextAvailability = (state.availabilityObservations ?? []).map((a) =>
        a.storeId === action.id ? { ...a, storeId: undefined } : a,
      );
      return {
        ...state,
        savedStores: nextStores,
        storePrefs: nextPrefs,
        shoppingTrips: nextTrips,
        purchases: nextPurchases,
        availabilityObservations: nextAvailability,
      };
    }
    case 'stores/setPrimary': {
      const primaryId = action.id ?? undefined;
      return {
        ...state,
        storePrefs: { ...(state.storePrefs ?? DEFAULT_STORE_PREFS), primaryStoreId: primaryId },
        savedStores: primaryId
          ? selectSavedStore(state.savedStores ?? [], primaryId)
          : state.savedStores ?? [],
      };
    }
    case 'trips/add': {
      const existing = state.shoppingTrips ?? [];
      if (existing.some((t) => t.batchId === action.trip.batchId || t.id === action.trip.id)) {
        return state;
      }
      return { ...state, shoppingTrips: [action.trip, ...existing] };
    }
    case 'trips/clear':
      return { ...state, shoppingTrips: [] };
    case 'storePrefs/set':
      return { ...state, storePrefs: action.prefs };
    case 'receipt/import': {
      const existingPrints = state.importedReceiptFingerprints ?? [];
      // Idempotency guard: never import the same batchId or receipt fingerprint twice.
      if (
        state.purchases.some((p) => p.batchId === action.batchId) ||
        (!action.allowDuplicate && isDuplicateReceipt(action.fingerprint, existingPrints))
      ) {
        return state;
      }

      // 1. Add purchased groceries to inventory.
      let inventory = state.inventory;
      for (const item of action.items) {
        inventory = addInventoryItem(
          inventory,
          {
            name: item.name,
            category: item.category,
            quantity: item.quantity,
            location: defaultLocationFor(item.category),
            staple: false,
          },
          genId,
        );
      }

      // 2. Subtract purchased quantities from matching shopping list items (preserve partial remainder).
      const boughtQtyByKey = new Map<string, number>();
      for (const item of action.items) {
        const k = normalizeIngredient(item.name);
        boughtQtyByKey.set(k, (boughtQtyByKey.get(k) ?? 0) + Math.max(1, item.quantity));
      }
      const shoppingList: typeof state.shoppingList = [];
      for (const li of state.shoppingList) {
        const k = normalizeIngredient(li.name);
        const bought = boughtQtyByKey.get(k);
        if (!bought) {
          shoppingList.push(li);
        } else if (li.quantity > bought) {
          shoppingList.push({ ...li, quantity: li.quantity - bought });
        }
      }

      // 3. Create shopping trip (updates store preference history) when a store is named.
      const tripId = action.storeName?.trim() ? genId() : undefined;
      const shoppingTrips = tripId
        ? [
            ...(state.shoppingTrips ?? []),
            buildShoppingTrip({
              id: tripId,
              batchId: action.batchId,
              storeId: action.storeId,
              storeName: action.storeName!.trim(),
              items: action.items.map((i) => ({
                name: i.name,
                category: i.category,
                quantity: i.quantity,
              })),
              totalSpend: action.totalSpend,
              shoppedAt: action.shoppedAt,
            }),
          ]
        : state.shoppingTrips ?? [];

      // 4. Record purchase_history entries.
      const newPurchases: Purchase[] = action.items.map((item) => ({
        id: genId(),
        name: item.name,
        category: item.category,
        quantity: item.quantity,
        batchId: action.batchId,
        storeId: action.storeId,
        shoppingTripId: tripId,
        unitPrice: item.unitPrice,
        receiptFingerprint: action.fingerprint,
        purchasedAt: action.shoppedAt,
      }));

      // 5. Record historical prices for items that have a confirmed unit price.
      const newPriceEntries: PriceHistoryEntry[] = action.items
        .filter((item) => item.unitPrice !== undefined && item.unitPrice > 0)
        .map((item) => ({
          id: genId(),
          itemName: item.name,
          normalizedName: normalizeIngredient(item.name),
          category: item.category,
          unitPrice: item.unitPrice!,
          pricePaidCents: toMinorUnits(item.unitPrice! * Math.max(1, item.quantity)),
          quantity: Math.max(1, item.quantity),
          unit: 'item' as const,
          currency: action.currency,
          storeId: action.storeId,
          storeName: action.storeName?.trim() || undefined,
          recordedAt: action.shoppedAt,
        }));

      // 6. Learn user-confirmed abbreviation mappings locally.
      let receiptAbbrevMap = state.receiptAbbrevMap ?? {};
      for (const item of action.items) {
        receiptAbbrevMap = learnAbbreviationMapping(receiptAbbrevMap, item.rawName, item.name);
      }

      // 6b. Record confirmed 'purchased' availability observations when store is known.
      const newAvailabilityObs: AvailabilityObservation[] = action.storeName?.trim()
        ? action.items.map((item) => ({
            id: genId(),
            storeId: action.storeId,
            storeName: action.storeName!.trim(),
            itemName: item.name,
            normalizedName: normalizeIngredient(item.name),
            status: 'purchased' as const,
            observedAt: action.shoppedAt,
          }))
        : [];

      const importedReceiptFingerprints = existingPrints.includes(action.fingerprint)
        ? existingPrints
        : [...existingPrints.slice(-199), action.fingerprint];

      return {
        ...state,
        inventory,
        shoppingList,
        purchases: [...state.purchases, ...newPurchases],
        shoppingTrips,
        priceHistory: [...(state.priceHistory ?? []), ...newPriceEntries],
        availabilityObservations: [
          ...newAvailabilityObs,
          ...(state.availabilityObservations ?? []),
        ],
        receiptAbbrevMap,
        importedReceiptFingerprints,
      };
    }
    case 'price/record':
      return {
        ...state,
        priceHistory: [...(state.priceHistory ?? []), action.entry],
      };
    case 'substitution/accept': {
      const target = state.shoppingList.find((li) => li.id === action.itemId);
      const nextQty = action.newQuantity ?? target?.quantity ?? 1;
      const repKey = normalizeIngredient(action.replacementName);
      // Merge into any existing unchecked row with the same name so cloud sync
      // never violates the unique unchecked-name index, and always uncheck.
      const existingUnchecked = state.shoppingList.find(
        (li) => li.id !== action.itemId && !li.checked && normalizeIngredient(li.name) === repKey,
      );
      const nextList = existingUnchecked
        ? state.shoppingList
            .filter((li) => li.id !== action.itemId)
            .map((li) =>
              li.id === existingUnchecked.id
                ? {
                    ...li,
                    quantity: li.quantity + nextQty,
                    reason: `Substituted for ${action.originalName}`,
                  }
                : li,
            )
        : state.shoppingList.map((li) =>
            li.id === action.itemId
              ? {
                  ...li,
                  name: action.replacementName,
                  quantity: nextQty,
                  checked: false,
                  reason: `Substituted for ${action.originalName}`,
                }
              : li,
          );
      return {
        ...state,
        shoppingList: nextList,
        substitutionFeedback: recordSubstitutionDecision(
          state.substitutionFeedback ?? [],
          {
            id: action.feedbackId,
            originalName: action.originalName,
            replacementName: action.replacementName,
            decision: 'accepted',
          },
        ),
      };
    }
    case 'substitution/reject':
      return {
        ...state,
        substitutionFeedback: recordSubstitutionDecision(
          state.substitutionFeedback ?? [],
          {
            id: action.feedbackId,
            originalName: action.originalName,
            replacementName: action.replacementName,
            decision: 'rejected',
          },
        ),
      };
    case 'availability/record':
      return {
        ...state,
        availabilityObservations: [
          action.observation,
          ...(state.availabilityObservations ?? []),
        ],
      };
    default:
      return state;
  }
}

/** Seeds for the dev "Reset demo data" tool — remapped to fresh uuids. */
const seedState = (): AppState => ({
  inventory: SEED_INVENTORY.map((i) => ({ ...i, id: genId() })),
  shoppingList: SEED_SHOPPING_LIST.map((i) => ({ ...i, id: genId() })),
  scans: SEED_SCANS.map((i) => ({ ...i, id: genId() })),
  purchases: SEED_PURCHASES.map((i) => ({ ...i, id: genId() })),
  savedRecipes: [],
  preferences: [],
  mealPlans: [],
  consumptions: [],
  dietary: { tags: [] },
  inventoryEvents: [],
  predictionPrefs: {
    shoppingDays: [6],
    coverageDays: 7,
    reminderDays: 3,
    safetyDays: 0,
    autoSuggest: true,
    notificationsEnabled: false,
  },
  predictionSnapshots: [],
  savedStores: [],
  shoppingTrips: [],
  storePrefs: { ...DEFAULT_STORE_PREFS },
});

export interface AppStore {
  state: AppState;
  /** Per-ingredient forecasts (depletion, cadence, shortages) — recomputed
   * whenever the underlying state changes. */
  predictions: import('@/domain/predictions').IngredientPrediction[];
  /** True when the last cloud push failed (data remains safe locally). */
  syncError: boolean;
  /** True while account data is being loaded from the cloud. */
  cloudLoading: boolean;
  /** Legacy local data is available to import into this account. */
  migrationOffer: boolean;
  addItem: (draft: InventoryDraft) => void;
  updateItem: (id: string, patch: Partial<Omit<InventoryItem, 'id'>>) => void;
  removeItem: (id: string) => void;
  adjustItemQuantity: (id: string, delta: number) => void;
  /** Marks an item wasted: quantity → 0 + 'discarded' event. */
  discardItem: (id: string) => void;
  addListItem: (draft: ListDraft) => void;
  addListItems: (drafts: ListDraft[]) => void;
  toggleChecked: (id: string) => void;
  adjustListQuantity: (id: string, delta: number) => void;
  removeListItem: (id: string) => void;
  /** Checks off purchases → moves them into inventory + purchase history + optional shopping trip. */
  clearPurchased: (opts?: {
    storeId?: string;
    storeName?: string;
    totalSpend?: number;
  }) => void;
  /** Records a confirmed scan and adds its detections to the inventory. */
  confirmDetections: (
    source: ScanRecord['source'],
    detections: DetectedItem[],
    imageUri?: string,
  ) => void;
  saveRecipe: (meal: Omit<Meal, 'id'>) => void;
  removeRecipe: (id: string) => void;
  /** 'Always keep stocked' — overrides learned scores. */
  alwaysStock: (
    name: string,
    opts?: { quantity?: number },
  ) => void;
  /** Stop the 'always' preference for an item (removes the pref row). */
  stopAlwaysStocking: (name: string) => void;
  /** Never recommend this item. */
  disableRecommendations: (name: string) => void;
  /** Re-enable recommendations for a 'never' item. */
  enableRecommendations: (name: string) => void;
  /** Hide a recommendation for the configured dismiss window. */
  dismissRecommendation: (name: string) => void;
  /** Undo a dismissal early. */
  restoreRecommendation: (name: string) => void;
  /** Adds a meal to the week plan (snacks append; other slots replace same slot). */
  planMeal: (
    meal: Meal,
    weekStart: string,
    day: number,
    slot: MealPlan['entries'][number]['slot'],
    servings: number,
    time?: string,
  ) => void;
  removePlannedMeal: (weekStart: string, entryId: string) => void;
  setPlannedServings: (weekStart: string, entryId: string, servings: number) => void;
  setPlannedTime: (weekStart: string, entryId: string, time: string) => void;
  /** Rebuilds the generated portion of the list from the week plan +
   * personalized restocks. Manual rows are preserved; idempotent. */
  generateShoppingList: (weekStart: string) => number;
  /** Confirms a cooked plan entry: deducts inventory, records consumption,
   * marks the entry cooked. Transactional + idempotent server-side.
   * `overrides` replaces the computed deductions (user-adjusted amounts). */
  markCooked: (weekStart: string, entryId: string, overrides?: Deduction[]) => void;
  /** Ad-hoc "mark as cooked" for a recipe that isn't on the plan. */
  cookMealNow: (meal: Meal, servings: number, overrides?: Deduction[]) => void;
  setDietaryPrefs: (prefs: DietaryPrefs) => void;
  setPredictionPrefs: (prefs: PredictionPrefs) => void;
  saveStore: (draft: SaveStoreDraft) => string | undefined;
  selectStore: (id: string) => void;
  toggleFavoriteStore: (id: string) => void;
  setStoreLabel: (id: string, label: string) => void;
  removeSavedStore: (id: string) => void;
  setPrimaryStore: (id: string | null) => void;
  setStorePrefs: (prefs: StorePreferences) => void;
  clearShoppingHistory: () => void;
  /** Transactionally & idempotently imports a confirmed receipt into inventory,
   * shopping list, purchase history, store trips, price history, and learned abbreviations. */
  confirmReceiptImport: (params: {
    fingerprint: string;
    storeId?: string;
    storeName?: string;
    transactionDate?: string;
    totalSpend?: number;
    currency: ReceiptCurrency;
    items: {
      rawName: string;
      name: string;
      category: InventoryItem['category'];
      quantity: number;
      unitPrice?: number;
    }[];
    allowDuplicate?: boolean;
  }) => { imported: boolean; duplicateReason?: string; addedCount: number };
  /** Records a manually entered purchase price locally for historical price intelligence. */
  recordManualPrice: (params: {
    itemName: string;
    brand?: string;
    category: InventoryItem['category'];
    storeId?: string;
    storeName?: string;
    pricePaidCents: number;
    discountCents?: number;
    quantity?: number;
    packageSize?: number;
    unit?: PriceHistoryEntry['unit'];
    currency?: ReceiptCurrency;
    recordedAt?: string;
  }) => void;
  /** Replaces a shopping list item after explicit user confirmation and records accepted feedback. */
  acceptSubstitution: (params: {
    itemId: string;
    originalName: string;
    replacementName: string;
    newQuantity?: number;
  }) => void;
  /** Records a rejected substitution so it is demoted in future recommendations. */
  rejectSubstitution: (params: {
    originalName: string;
    replacementName: string;
  }) => void;
  /** Records a confirmed historical item availability observation for a store. */
  recordAvailabilityObservation: (params: {
    storeId?: string;
    storeName: string;
    itemName: string;
    status: AvailabilityStatus;
  }) => void;
  /** One-time import of pre-auth local data into this account. */
  importLegacyData: () => Promise<void>;
  dismissMigration: () => Promise<void>;
  /** Restores seed data (settings screen). */
  resetData: () => void;
}

const StoreContext = createContext<AppStore | null>(null);
const SYNC_DEBOUNCE_MS = 600;

export function AppProvider({ children }: { children: ReactNode }) {
  const { userId, isGuest } = useAuth();
  const syncUserId = isGuest ? null : userId;
  const [state, dispatch] = useReducer(reducer, undefined, emptyState);
  const [ready, setReady] = useState(false);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [syncError, setSyncError] = useState(false);
  const [migrationOffer, setMigrationOffer] = useState(false);
  const synced = useRef(false); // true once remote state has been loaded
  const cacheReady = useRef(false); // true once local cache has been read (even offline)
  const remoteIds = useRef<RemoteIds>(emptyRemoteIds());
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // ── Hydrate: local cache first (fast paint), then authoritative remote ──
  useEffect(() => {
    if (!userId) {
      // Wipe any previous account's state so nothing leaks across sessions.
      Promise.resolve().then(() =>
        dispatch({ type: 'state/hydrate', state: emptyState() }),
      );
      return;
    }
    let cancelled = false;
    synced.current = false;
    cacheReady.current = false;
    remoteIds.current = emptyRemoteIds();

    if (isGuest) {
      (async () => {
        const cached = await readCache(userId);
        if (cancelled) return;
        dispatch({
          type: 'state/hydrate',
          state: isEmptyState(cached) ? seedState() : cached,
        });
        cacheReady.current = true;
        synced.current = true;
        setSyncError(false);
        setCloudLoading(false);
        setReady(true);
      })();
      return () => {
        cancelled = true;
      };
    }

    (async () => {
      const cached = await readCache(userId);
      if (!cancelled && !isEmptyState(cached)) {
        dispatch({ type: 'state/hydrate', state: cached });
      }
      if (!cancelled) {
        cacheReady.current = true;
      }
      setCloudLoading(true);
      try {
        const remote = await loadRemoteState();
        if (cancelled) return;
        // Preserve saved-store, trip, availability, and substitution edits made while offline.
        const mergedStores = mergeOfflineSavedStores(
          remote.savedStores,
          cached?.savedStores ?? [],
        );
        const remoteTripIds = new Set(remote.shoppingTrips.map((t) => t.id));
        const mergedTrips = [
          ...remote.shoppingTrips,
          ...(cached?.shoppingTrips ?? []).filter((t) => !remoteTripIds.has(t.id)),
        ];
        const remoteAvailIds = new Set((remote.availabilityObservations ?? []).map((a) => a.id));
        const mergedAvailability = [
          ...(remote.availabilityObservations ?? []),
          ...(cached?.availabilityObservations ?? []).filter((a) => !remoteAvailIds.has(a.id)),
        ];
        const remoteSubKeys = new Set(
          (remote.substitutionFeedback ?? []).map(
            (f) => `${f.originalNormalized}|${f.replacementNormalized}`,
          ),
        );
        const mergedSubFeedback = [
          ...(remote.substitutionFeedback ?? []),
          ...(cached?.substitutionFeedback ?? []).filter(
            (f) => !remoteSubKeys.has(`${f.originalNormalized}|${f.replacementNormalized}`),
          ),
        ];
        dispatch({
          type: 'state/hydrate',
          state: {
            ...remote,
            savedStores: mergedStores,
            shoppingTrips: mergedTrips,
            availabilityObservations: mergedAvailability,
            substitutionFeedback: mergedSubFeedback,
          },
        });
        remoteIds.current = remoteIdsFromState(remote);
        synced.current = true;
        setSyncError(false);
      } catch {
        // Offline or API down — keep the cache; cacheReady stays true so offline
        // edits persist locally across restarts until cloud sync resumes.
        if (!cancelled) setSyncError(true);
      } finally {
        if (!cancelled) {
          setCloudLoading(false);
          setReady(true);
        }
      }
      if (!cancelled && (await legacyStateExists())) setMigrationOffer(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [userId, isGuest]);

  // Cache every state change for the signed-in account or guest demo,
  // including mutations made while launched offline (`cacheReady.current`).
  useEffect(() => {
    if (!userId || !cacheReady.current) return;
    writeCache(userId, state);
  }, [state, userId]);

  // Debounced replay-diff sync, one effect per collection (disabled in guest mode).
  useCollectionSync(syncUserId, synced, remoteIds, 'inventory', state.inventory, setSyncError);
  useCollectionSync(syncUserId, synced, remoteIds, 'list', state.shoppingList, setSyncError);
  useCollectionSync(syncUserId, synced, remoteIds, 'scans', state.scans, setSyncError);
  useCollectionSync(syncUserId, synced, remoteIds, 'recipes', state.savedRecipes, setSyncError);
  useCollectionSync(syncUserId, synced, remoteIds, 'prefs', state.preferences, setSyncError);
  useCollectionSync(syncUserId, synced, remoteIds, 'plans', state.mealPlans, setSyncError);
  useCollectionSync(syncUserId, synced, remoteIds, 'consumptions', state.consumptions, setSyncError);
  useCollectionSync(syncUserId, synced, remoteIds, 'events', state.inventoryEvents, setSyncError);
  useCollectionSync(syncUserId, synced, remoteIds, 'snapshots', state.predictionSnapshots, setSyncError);

  // Sync savedStores before shoppingTrips via a serialized queue so
  // shopping_trips.store_id FK never races a newly saved store and
  // concurrent uploads never replay stale trip snapshots.
  const activeSyncUserIdRef = useRef<string | null>(syncUserId);
  const lastPushedStoresRef = useRef<AppState['savedStores'] | null>(null);
  const lastPushedTripsRef = useRef<AppState['shoppingTrips'] | null>(null);
  const storeTripSyncQueueRef = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    activeSyncUserIdRef.current = syncUserId;
    lastPushedStoresRef.current = null;
    lastPushedTripsRef.current = null;
  }, [syncUserId]);
  useEffect(() => {
    if (!syncUserId || !synced.current) return;
    if (
      state.savedStores === lastPushedStoresRef.current &&
      state.shoppingTrips === lastPushedTripsRef.current
    ) {
      return;
    }
    const timer = setTimeout(() => {
      storeTripSyncQueueRef.current = storeTripSyncQueueRef.current.then(async () => {
        if (activeSyncUserIdRef.current !== syncUserId || !synced.current) return;
        const latestStores = stateRef.current.savedStores;
        const latestTrips = stateRef.current.shoppingTrips;
        if (latestStores !== lastPushedStoresRef.current) {
          const storesOk = await pushCollection(
            syncUserId,
            'stores',
            latestStores,
            remoteIds.current,
          );
          if (activeSyncUserIdRef.current !== syncUserId || !synced.current) return;
          if (!storesOk) {
            setSyncError(true);
            return;
          }
          lastPushedStoresRef.current = latestStores;
        }
        if (latestTrips !== lastPushedTripsRef.current) {
          const tripsOk = await pushCollection(
            syncUserId,
            'trips',
            latestTrips,
            remoteIds.current,
          );
          if (activeSyncUserIdRef.current !== syncUserId || !synced.current) return;
          if (!tripsOk) {
            setSyncError(true);
            return;
          }
          lastPushedTripsRef.current = latestTrips;
        }
        setSyncError(false);
      });
    }, SYNC_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [state.savedStores, state.shoppingTrips, syncUserId]);

  useCollectionSync(
    syncUserId,
    synced,
    remoteIds,
    'subFeedback',
    state.substitutionFeedback ?? [],
    setSyncError,
  );
  useCollectionSync(
    syncUserId,
    synced,
    remoteIds,
    'availability',
    state.availabilityObservations ?? [],
    setSyncError,
  );

  // Dietary + prediction preferences are single rows, not collections.
  useEffect(() => {
    if (!syncUserId || !synced.current) return;
    const timer = setTimeout(() => {
      pushDietary(syncUserId, state.dietary).then((ok) => setSyncError(!ok));
    }, SYNC_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [syncUserId, state.dietary]);

  useEffect(() => {
    if (!syncUserId || !synced.current) return;
    const timer = setTimeout(() => {
      pushPredictionPrefs(syncUserId, state.predictionPrefs).then((ok) => setSyncError(!ok));
    }, SYNC_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [syncUserId, state.predictionPrefs]);

  useEffect(() => {
    if (!syncUserId || !synced.current) return;
    const timer = setTimeout(() => {
      pushStorePrefs(syncUserId, state.storePrefs).then((ok) => setSyncError(!ok));
    }, SYNC_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [syncUserId, state.storePrefs]);

  // Live per-ingredient forecasts — pure, local, no API calls.
  const predictions = useMemo(
    () =>
      predictIngredients({
        inventory: state.inventory,
        purchases: state.purchases,
        consumptions: state.consumptions,
        scans: state.scans,
        events: state.inventoryEvents,
        plans: state.mealPlans,
        list: state.shoppingList,
        prefs: state.predictionPrefs,
      }),
    [
      state.inventory,
      state.purchases,
      state.consumptions,
      state.scans,
      state.inventoryEvents,
      state.mealPlans,
      state.shoppingList,
      state.predictionPrefs,
    ],
  );

  // Record + resolve prediction snapshots (debounced, once per key per day).
  useEffect(() => {
    if (!userId || !synced.current) return;
    const timer = setTimeout(() => {
      const s = stateRef.current;
      const fresh = snapshotsToRecord(predictions, s.predictionSnapshots, genId);
      if (fresh.length) dispatch({ type: 'snapshots/append', snapshots: fresh });
      const events = deriveEvents({
        purchases: s.purchases,
        consumptions: s.consumptions,
        scans: s.scans,
        events: s.inventoryEvents,
      });
      const resolved = resolveSnapshots(s.predictionSnapshots, events, s.inventory);
      const changed = resolved.filter(
        (r, i) => r.outcome && !s.predictionSnapshots[i].outcome,
      );
      if (changed.length) dispatch({ type: 'snapshots/resolve', snapshots: changed });
    }, SYNC_DEBOUNCE_MS * 2);
    return () => clearTimeout(timer);
  }, [predictions, userId]);

  // Local notifications: cancel-all + reschedule keeps them deduped and
  // removes stale predictions. No-op when disabled or permission denied.
  useEffect(() => {
    if (!userId || !synced.current) return;
    const timer = setTimeout(() => {
      void syncNotifications(
        plannedNotifications(predictions, stateRef.current.predictionPrefs),
      );
    }, SYNC_DEBOUNCE_MS * 3);
    return () => clearTimeout(timer);
  }, [predictions, userId]);

  /**
   * Shared cook path for plan entries and ad-hoc meals: compute/accept
   * deductions, dispatch the local mutation, then the transactional RPC.
   * `target.id` set = plan entry; absent = ad-hoc cook (no entry marked).
   */
  const cookConfirmed = useCallback((
    target: { id?: string; meal: Meal; servings: number },
    overrides?: Deduction[],
  ) => {
    if (!userId) return;
    const batchId = newBatchId();
    const entry = {
      id: target.id ?? '',
      day: 0,
      slot: 'dinner' as const,
      meal: target.meal,
      servings: target.servings,
    };
    const deductions =
      overrides ?? planDeductions(entry, stateRef.current.inventory).deductions;
    const consumption = consumptionFor(entry, batchId, genId);
    if (!target.id) consumption.entryId = undefined;
    dispatch({ type: 'meal/cook', consumption, deductions });
    if (isGuest) return;
    recordCookedMeal(
      batchId,
      target.id ?? null,
      target.meal.name,
      target.servings,
      consumption.ingredients,
      deductions.map((d) => ({ itemId: d.itemId, amount: d.amount })),
    )
      .then(() => {
        remoteIds.current.consumptions.add(consumption.id);
        setSyncError(false);
      })
      .catch(async () => {
        // Replay pushes reconcile consumption + inventory afterwards.
        await pushCollection(
          userId,
          'consumptions',
          [...stateRef.current.consumptions],
          remoteIds.current,
        );
        setSyncError(true);
      });
  }, [userId, isGuest]);

  const store = useMemo<AppStore>(
    () => ({
      state,
      predictions,
      syncError,
      cloudLoading,
      migrationOffer,
      addItem: (draft) => dispatch({ type: 'inventory/add', draft }),
      updateItem: (id, patch) => dispatch({ type: 'inventory/update', id, patch }),
      removeItem: (id) => dispatch({ type: 'inventory/remove', id }),
      adjustItemQuantity: (id, delta) => dispatch({ type: 'inventory/adjust', id, delta }),
      discardItem: (id) => dispatch({ type: 'inventory/discard', id }),
      addListItem: (draft) => dispatch({ type: 'list/add', draft }),
      addListItems: (drafts) => dispatch({ type: 'list/addMany', drafts }),
      toggleChecked: (id) => dispatch({ type: 'list/toggle', id }),
      adjustListQuantity: (id, delta) => dispatch({ type: 'list/adjust', id, delta }),
      removeListItem: (id) => dispatch({ type: 'list/remove', id }),
      clearPurchased: (opts) => {
        const checked = state.shoppingList.filter((i) => i.checked);
        if (!checked.length || !userId) return;
        const batchId = newBatchId();
        const now = new Date().toISOString();
        const tripId = opts?.storeName ? genId() : undefined;
        const purchases: Purchase[] = checked.map((it) => ({
          id: genId(),
          name: it.name,
          category: it.category,
          quantity: it.quantity,
          batchId,
          storeId: opts?.storeId,
          shoppingTripId: tripId,
          purchasedAt: now,
        }));
        dispatch({ type: 'list/clearChecked', purchases });
        if (tripId && opts?.storeName) {
          dispatch({
            type: 'trips/add',
            trip: buildShoppingTrip({
              id: tripId,
              userId,
              batchId,
              storeId: opts.storeId,
              storeName: opts.storeName,
              items: checked.map((it) => ({
                name: it.name,
                category: it.category,
                quantity: it.quantity,
              })),
              totalSpend: opts.totalSpend,
              shoppedAt: now,
            }),
          });
        }
        if (isGuest) return;
        // Transactional + idempotent server-side; the replay effects reconcile
        // inventory/list afterwards regardless of outcome.
        recordPurchaseBatch(
          batchId,
          purchases.map((p) => ({
            id: p.id,
            name: p.name,
            category: p.category,
            quantity: p.quantity,
            location: defaultLocationFor(p.category),
          })),
          checked.map((i) => i.id),
        )
          .then(() => {
            for (const p of purchases) remoteIds.current.purchases.add(p.id);
            setSyncError(false);
          })
          .catch(async () => {
            // Fallback: insert the purchase rows directly (still deduped by the
            // batch_id unique index); inventory/list reconcile via replay.
            await pushCollection(
              userId,
              'purchases',
              [...stateRef.current.purchases],
              remoteIds.current,
            );
            setSyncError(true);
          });
      },
      confirmDetections: (source, detections, imageUri) => {
        dispatch({ type: 'scan/record', source, detections, imageUri });
        dispatch({ type: 'inventory/addMany', drafts: detectionsToDrafts(detections) });
      },
      saveRecipe: (meal) =>
        dispatch({ type: 'recipes/save', meal: { ...meal, id: genId() } }),
      removeRecipe: (id) => dispatch({ type: 'recipes/remove', id }),
      alwaysStock: (name, opts) =>
        dispatch({
          type: 'prefs/upsert',
          patch: {
            normalizedName: normalizeIngredient(name),
            displayName: name.trim(),
            preference: 'always',
            preferredQuantity: opts?.quantity,
            dismissedUntil: null,
          },
        }),
      stopAlwaysStocking: (name) =>
        dispatch({ type: 'prefs/remove', normalizedName: normalizeIngredient(name) }),
      disableRecommendations: (name) =>
        dispatch({
          type: 'prefs/upsert',
          patch: {
            normalizedName: normalizeIngredient(name),
            displayName: name.trim(),
            preference: 'never',
          },
        }),
      enableRecommendations: (name) =>
        dispatch({ type: 'prefs/remove', normalizedName: normalizeIngredient(name) }),
      dismissRecommendation: (name) =>
        dispatch({
          type: 'prefs/upsert',
          patch: {
            normalizedName: normalizeIngredient(name),
            displayName: name.trim(),
            dismissedUntil: new Date(
              Date.now() + DEFAULT_PERSONALIZATION.dismissDays * 86_400_000,
            ).toISOString(),
          },
        }),
      restoreRecommendation: (name) => {
        const key = normalizeIngredient(name);
        const pref = state.preferences.find((p) => p.normalizedName === key);
        // A dismiss-only row disappears entirely once restored.
        if (pref && !pref.preference) {
          dispatch({ type: 'prefs/remove', normalizedName: key });
        } else {
          dispatch({
            type: 'prefs/upsert',
            patch: { normalizedName: key, displayName: name.trim(), dismissedUntil: null },
          });
        }
      },
      planMeal: (meal, weekStart, day, slot, servings, time) => {
        const plan =
          planForWeek(stateRef.current.mealPlans, weekStart) ?? createPlan(weekStart, genId);
        dispatch({
          type: 'plans/set',
          plan: upsertEntry(plan, { day, slot, time, meal, servings }, genId),
        });
      },
      removePlannedMeal: (weekStart, entryId) => {
        const plan = planForWeek(stateRef.current.mealPlans, weekStart);
        if (plan) dispatch({ type: 'plans/set', plan: removeEntry(plan, entryId) });
      },
      setPlannedServings: (weekStart, entryId, servings) => {
        const plan = planForWeek(stateRef.current.mealPlans, weekStart);
        if (plan) dispatch({ type: 'plans/set', plan: setEntryServings(plan, entryId, servings) });
      },
      setPlannedTime: (weekStart, entryId, time) => {
        const plan = planForWeek(stateRef.current.mealPlans, weekStart);
        if (plan) dispatch({ type: 'plans/set', plan: setEntryTime(plan, entryId, time) });
      },
      generateShoppingList: (weekStart) => {
        const plan = planForWeek(stateRef.current.mealPlans, weekStart);
        if (!plan) return 0;
        const s = stateRef.current;
        const manualNames = new Set(
          s.shoppingList
            .filter((it) => it.source === 'manual' && !it.checked)
            .map((it) => normalizeIngredient(it.name)),
        );
        const restock = restockRecommendations({
          inventory: s.inventory,
          scans: s.scans,
          purchases: s.purchases,
          preferences: s.preferences,
          // Items already on the list (any source) shouldn't re-suggest.
          listNames: new Set(s.shoppingList.filter((i) => !i.checked).map((i) => i.name)),
        });
        const drafts = generatePlanList(plan, s.inventory, restock, manualNames);
        dispatch({ type: 'list/regenerate', drafts });
        return drafts.length;
      },
      markCooked: (weekStart, entryId, overrides) => {
        const plan = planForWeek(stateRef.current.mealPlans, weekStart);
        const entry = plan?.entries.find((e) => e.id === entryId);
        if (!entry || entry.cookedAt) return; // already cooked → no double-deduct
        cookConfirmed(
          { id: entryId, meal: entry.meal, servings: entry.servings },
          overrides,
        );
      },
      cookMealNow: (meal, servings, overrides) =>
        cookConfirmed({ meal, servings }, overrides),
      setDietaryPrefs: (prefs) => dispatch({ type: 'dietary/set', prefs }),
      setPredictionPrefs: (prefs) => dispatch({ type: 'predPrefs/set', prefs }),
      importLegacyData: async () => {
        if (!userId) return;
        const legacy = await readLegacyState();
        const migrated = await importLegacyState(userId, legacy ?? {});
        // Merge migrated rows into current state, deduped by name+location.
        let inventory = stateRef.current.inventory;
        for (const it of migrated.inventory) {
          inventory = addInventoryItem(inventory, it, genId);
        }
        const next: AppState = {
          ...stateRef.current,
          inventory,
          shoppingList: mergeAllIntoList(
            stateRef.current.shoppingList,
            migrated.shoppingList,
            genId,
          ).list,
          scans: [...migrated.scans, ...stateRef.current.scans],
          purchases: [...stateRef.current.purchases, ...migrated.purchases],
        };
        for (const it of migrated.inventory) remoteIds.current.inventory.add(it.id);
        for (const it of migrated.shoppingList) remoteIds.current.list.add(it.id);
        for (const s of migrated.scans) remoteIds.current.scans.add(s.id);
        for (const p of migrated.purchases) remoteIds.current.purchases.add(p.id);
        dispatch({ type: 'state/hydrate', state: next });
        await markMigrationDone();
        setMigrationOffer(false);
      },
      dismissMigration: async () => {
        await markMigrationDone();
        setMigrationOffer(false);
      },
      saveStore: (draft) => {
        const name = draft.name.trim();
        if (!name) return undefined;
        const existing = (stateRef.current.savedStores ?? []).find((s) =>
          isSameStore(s, {
            name,
            address: draft.address?.trim() || undefined,
            latitude: draft.latitude,
            longitude: draft.longitude,
            providerId: draft.providerId?.trim() || undefined,
          }),
        );
        const id = existing?.id ?? draft.id ?? genId();
        dispatch({ type: 'stores/save', draft: { ...draft, id } });
        return id;
      },
      selectStore: (id) => dispatch({ type: 'stores/select', id }),
      toggleFavoriteStore: (id) => dispatch({ type: 'stores/favorite', id }),
      setStoreLabel: (id, label) => dispatch({ type: 'stores/label', id, label }),
      removeSavedStore: (id) => dispatch({ type: 'stores/remove', id }),
      setPrimaryStore: (id) => dispatch({ type: 'stores/setPrimary', id }),
      setStorePrefs: (prefs) => dispatch({ type: 'storePrefs/set', prefs }),
      clearShoppingHistory: () => dispatch({ type: 'trips/clear' }),
      confirmReceiptImport: (params) => {
        const current = stateRef.current;
        const cleanItems = params.items.filter(
          (i) => i.name.trim().length > 0 && i.quantity > 0,
        );
        if (cleanItems.length === 0) {
          return { imported: false, addedCount: 0 };
        }

        if (!params.allowDuplicate) {
          if (
            isDuplicateReceipt(
              params.fingerprint,
              current.importedReceiptFingerprints ?? [],
            )
          ) {
            return {
              imported: false,
              duplicateReason: 'This receipt was already imported.',
              addedCount: 0,
            };
          }
          const manualDup = findDuplicateManualPurchase(
            {
              storeName: params.storeName,
              transactionDate: params.transactionDate,
              total: params.totalSpend,
              items: cleanItems.map((i, idx) => ({
                id: String(idx),
                rawName: i.rawName,
                name: i.name,
                category: i.category,
                quantity: i.quantity,
                unitPrice: i.unitPrice,
                lineTotal: i.unitPrice !== undefined ? i.unitPrice * i.quantity : undefined,
              })),
            },
            current.purchases,
            current.shoppingTrips ?? [],
          );
          if (manualDup.isDuplicate) {
            return {
              imported: false,
              duplicateReason:
                manualDup.reason ?? 'A matching purchase was already recorded.',
              addedCount: 0,
            };
          }
        }

        const batchId = newBatchId();
        let shoppedAt = new Date().toISOString();
        if (params.transactionDate?.trim()) {
          const raw = params.transactionDate.trim();
          const mIso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
          if (mIso) {
            const y = Number(mIso[1]);
            const mo = Number(mIso[2]);
            const d = Number(mIso[3]);
            const dt = new Date(Date.UTC(y, mo - 1, d, 12, 0, 0));
            // Verify calendar date did not roll over (e.g. 2026-02-30 -> March)
            if (
              dt.getUTCFullYear() === y &&
              dt.getUTCMonth() === mo - 1 &&
              dt.getUTCDate() === d
            ) {
              shoppedAt = dt.toISOString();
            }
          } else {
            const parsed = new Date(raw);
            if (!Number.isNaN(parsed.getTime())) {
              shoppedAt = parsed.toISOString();
            }
          }
        }

        // Deduplicate case-insensitive product names within the same receipt batch
        // so Postgres unique (batch_id, lower(name)) never rolls back the batch.
        const mergedByLower = new Map<string, (typeof cleanItems)[number]>();
        for (const item of cleanItems) {
          const k = item.name.trim().toLowerCase();
          const prev = mergedByLower.get(k);
          if (prev) {
            mergedByLower.set(k, {
              ...prev,
              quantity: prev.quantity + item.quantity,
            });
          } else {
            mergedByLower.set(k, { ...item, name: item.name.trim() });
          }
        }
        const dedupedItems = [...mergedByLower.values()];

        dispatch({
          type: 'receipt/import',
          batchId,
          fingerprint: params.fingerprint,
          storeId: params.storeId,
          storeName: params.storeName,
          shoppedAt,
          totalSpend: params.totalSpend,
          currency: params.currency,
          items: dedupedItems,
          allowDuplicate: params.allowDuplicate,
        });

        if (!isGuest && userId) {
          const boughtKeys = new Set(cleanItems.map((i) => normalizeIngredient(i.name)));
          const matchedListIds = current.shoppingList
            .filter((li) => boughtKeys.has(normalizeIngredient(li.name)))
            .map((li) => li.id);
          recordPurchaseBatch(
            batchId,
            cleanItems.map((i) => ({
              id: genId(),
              name: i.name,
              category: i.category,
              quantity: i.quantity,
              location: defaultLocationFor(i.category),
            })),
            matchedListIds,
          )
            .then(() => setSyncError(false))
            .catch(() => setSyncError(true));
        }

        return { imported: true, addedCount: cleanItems.length };
      },
      recordManualPrice: (params) => {
        const cleanName = params.itemName.trim();
        if (!cleanName || params.pricePaidCents <= 0) return;
        const qty = Math.max(1, params.quantity ?? 1);
        const netCents = Math.max(0, params.pricePaidCents - (params.discountCents ?? 0));
        dispatch({
          type: 'price/record',
          entry: {
            id: genId(),
            itemName: cleanName,
            normalizedName: normalizeIngredient(cleanName),
            brand: params.brand?.trim() || undefined,
            category: params.category,
            unitPrice: Math.round(netCents / qty) / 100,
            pricePaidCents: Math.round(params.pricePaidCents),
            discountCents: params.discountCents ? Math.round(params.discountCents) : undefined,
            quantity: qty,
            packageSize: params.packageSize,
            unit: params.unit ?? 'item',
            currency: params.currency ?? 'USD',
            storeId: params.storeId,
            storeName: params.storeName?.trim() || undefined,
            recordedAt: params.recordedAt ?? new Date().toISOString(),
          },
        });
      },
      acceptSubstitution: (params) =>
        dispatch({
          type: 'substitution/accept',
          itemId: params.itemId,
          originalName: params.originalName,
          replacementName: params.replacementName,
          newQuantity: params.newQuantity,
          feedbackId: genId(),
        }),
      rejectSubstitution: (params) =>
        dispatch({
          type: 'substitution/reject',
          originalName: params.originalName,
          replacementName: params.replacementName,
          feedbackId: genId(),
        }),
      recordAvailabilityObservation: (params) => {
        const cleanStore = params.storeName.trim();
        const cleanItem = params.itemName.trim();
        if (!cleanStore || !cleanItem) return;
        dispatch({
          type: 'availability/record',
          observation: {
            id: genId(),
            storeId: params.storeId,
            storeName: cleanStore,
            itemName: cleanItem,
            normalizedName: normalizeIngredient(cleanItem),
            status: params.status,
            observedAt: new Date().toISOString(),
          },
        });
      },
      resetData: () => dispatch({ type: 'state/resetDemo', state: seedState() }),
    }),
    [state, userId, isGuest, syncError, cloudLoading, migrationOffer, predictions, cookConfirmed],
  );

  // With no signed-in user the store is inert (auth screens don't consume
  // it); a real user always goes through remote hydration before use.
  const isReady = userId == null || ready;

  return (
    <StoreContext.Provider value={store}>
      {isReady ? children : <LoadingView />}
    </StoreContext.Provider>
  );
}

/** Debounces a collection and pushes it to Supabase on change. */
function useCollectionSync(
  userId: string | null,
  synced: React.MutableRefObject<boolean>,
  remoteIds: React.MutableRefObject<RemoteIds>,
  collection:
    | 'inventory'
    | 'list'
    | 'scans'
    | 'recipes'
    | 'prefs'
    | 'plans'
    | 'consumptions'
    | 'events'
    | 'snapshots'
    | 'stores'
    | 'trips'
    | 'subFeedback'
    | 'availability',
  items: { id: string }[],
  setSyncError: (v: boolean) => void,
) {
  useEffect(() => {
    if (!userId || !synced.current) return;
    const timer = setTimeout(() => {
      pushCollection(userId, collection, items, remoteIds.current).then((ok) => {
        if (!ok) setSyncError(true);
        else setSyncError(false);
      });
    }, SYNC_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [items, userId, synced, remoteIds, collection, setSyncError]);
}

function LoadingView() {
  return (
    <View style={loadingStyles.wrap}>
      <View style={loadingStyles.mark}>
        <Ionicons name="leaf" size={30} color="#FFFFFF" />
      </View>
      <Text style={loadingStyles.title}>Fridge Check</Text>
      <ActivityIndicator color={Brand.green700} />
    </View>
  );
}

const loadingStyles = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    backgroundColor: Brand.cream,
  },
  mark: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: Brand.green900,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: Brand.green900,
  },
});

export function useAppStore(): AppStore {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useAppStore must be used inside <AppProvider>');
  return ctx;
}
