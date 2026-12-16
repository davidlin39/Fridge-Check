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
  DetectedItem,
  InventoryItem,
  Meal,
  Purchase,
  ScanRecord,
  Unit,
} from '@/domain/types';
import { DEFAULT_PERSONALIZATION, normalizeIngredient } from '@/domain/personalization';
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
import type { AppState } from '@/lib/app-state';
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
  recordPurchaseBatch,
  remoteIdsFromState,
  type RemoteIds,
} from '@/lib/sync';
import { useAuth } from '@/store/AuthContext';

const genId = () => Crypto.randomUUID();

export type { AppState } from '@/lib/app-state';

type Action =
  | { type: 'state/hydrate'; state: AppState }
  | { type: 'inventory/add'; draft: InventoryDraft }
  | { type: 'inventory/addMany'; drafts: InventoryDraft[] }
  | { type: 'inventory/update'; id: string; patch: Partial<Omit<InventoryItem, 'id'>> }
  | { type: 'inventory/remove'; id: string }
  | { type: 'inventory/adjust'; id: string; delta: number }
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
        preferredUnit?: Unit;
        dismissedUntil?: string | null;
      };
    }
  | { type: 'prefs/remove'; normalizedName: string };

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'state/hydrate':
      return action.state;
    case 'inventory/add':
      return { ...state, inventory: addInventoryItem(state.inventory, action.draft, genId) };
    case 'inventory/addMany': {
      let inventory = state.inventory;
      for (const draft of action.drafts) {
        inventory = addInventoryItem(inventory, draft, genId);
      }
      return { ...state, inventory };
    }
    case 'inventory/update':
      return { ...state, inventory: updateInventoryItem(state.inventory, action.id, action.patch) };
    case 'inventory/remove':
      return { ...state, inventory: removeInventoryItem(state.inventory, action.id) };
    case 'inventory/adjust':
      return { ...state, inventory: adjustQuantity(state.inventory, action.id, action.delta) };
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
      for (const p of action.purchases) {
        inventory = addInventoryItem(
          inventory,
          {
            name: p.name,
            category: p.category,
            quantity: p.quantity,
            unit: p.unit,
            location: defaultLocationFor(p.category),
            staple: false,
          },
          genId,
        );
      }
      return {
        ...state,
        inventory,
        shoppingList: remaining,
        purchases: [...state.purchases, ...action.purchases],
      };
    }
    case 'scan/record':
      return {
        ...state,
        scans: [
          {
            id: genId(),
            createdAt: new Date().toISOString(),
            source: action.source,
            imageUri: action.imageUri,
            detections: action.detections,
          },
          ...state.scans,
        ],
      };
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
            preferredUnit: patch.preferredUnit,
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
});

export interface AppStore {
  state: AppState;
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
  addListItem: (draft: ListDraft) => void;
  addListItems: (drafts: ListDraft[]) => void;
  toggleChecked: (id: string) => void;
  adjustListQuantity: (id: string, delta: number) => void;
  removeListItem: (id: string) => void;
  /** Checks off purchases → moves them into inventory + purchase history. */
  clearPurchased: () => void;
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
    opts?: { quantity?: number; unit?: Unit },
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
  /** One-time import of pre-auth local data into this account. */
  importLegacyData: () => Promise<void>;
  dismissMigration: () => Promise<void>;
  /** Restores seed data (settings screen). */
  resetData: () => void;
}

const StoreContext = createContext<AppStore | null>(null);
const SYNC_DEBOUNCE_MS = 600;

export function AppProvider({ children }: { children: ReactNode }) {
  const { userId } = useAuth();
  const [state, dispatch] = useReducer(reducer, undefined, emptyState);
  const [ready, setReady] = useState(false);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [syncError, setSyncError] = useState(false);
  const [migrationOffer, setMigrationOffer] = useState(false);
  const synced = useRef(false); // true once remote state has been loaded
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
    remoteIds.current = emptyRemoteIds();

    (async () => {
      const cached = await readCache(userId);
      if (!cancelled && !isEmptyState(cached)) {
        dispatch({ type: 'state/hydrate', state: cached });
      }
      setCloudLoading(true);
      try {
        const remote = await loadRemoteState();
        if (cancelled) return;
        dispatch({ type: 'state/hydrate', state: remote });
        remoteIds.current = remoteIdsFromState(remote);
        synced.current = true;
        setSyncError(false);
      } catch {
        // Offline or API down — keep the cache; pushes retry on next change.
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
  }, [userId]);

  // Cache every state change for the signed-in account.
  useEffect(() => {
    if (!userId || !synced.current) return;
    writeCache(userId, state);
  }, [state, userId]);

  // Debounced replay-diff sync, one effect per collection.
  useCollectionSync(userId, synced, remoteIds, 'inventory', state.inventory, setSyncError);
  useCollectionSync(userId, synced, remoteIds, 'list', state.shoppingList, setSyncError);
  useCollectionSync(userId, synced, remoteIds, 'scans', state.scans, setSyncError);
  useCollectionSync(userId, synced, remoteIds, 'recipes', state.savedRecipes, setSyncError);
  useCollectionSync(userId, synced, remoteIds, 'prefs', state.preferences, setSyncError);

  const store = useMemo<AppStore>(
    () => ({
      state,
      syncError,
      cloudLoading,
      migrationOffer,
      addItem: (draft) => dispatch({ type: 'inventory/add', draft }),
      updateItem: (id, patch) => dispatch({ type: 'inventory/update', id, patch }),
      removeItem: (id) => dispatch({ type: 'inventory/remove', id }),
      adjustItemQuantity: (id, delta) => dispatch({ type: 'inventory/adjust', id, delta }),
      addListItem: (draft) => dispatch({ type: 'list/add', draft }),
      addListItems: (drafts) => dispatch({ type: 'list/addMany', drafts }),
      toggleChecked: (id) => dispatch({ type: 'list/toggle', id }),
      adjustListQuantity: (id, delta) => dispatch({ type: 'list/adjust', id, delta }),
      removeListItem: (id) => dispatch({ type: 'list/remove', id }),
      clearPurchased: () => {
        const checked = state.shoppingList.filter((i) => i.checked);
        if (!checked.length || !userId) return;
        const batchId = newBatchId();
        const purchases: Purchase[] = checked.map((it) => ({
          id: genId(),
          name: it.name,
          category: it.category,
          quantity: it.quantity,
          unit: it.unit,
          batchId,
          purchasedAt: new Date().toISOString(),
        }));
        dispatch({ type: 'list/clearChecked', purchases });
        // Transactional + idempotent server-side; the replay effects reconcile
        // inventory/list afterwards regardless of outcome.
        recordPurchaseBatch(
          batchId,
          purchases.map((p) => ({
            id: p.id,
            name: p.name,
            category: p.category,
            quantity: p.quantity,
            unit: p.unit,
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
            preferredUnit: opts?.unit,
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
      resetData: () => dispatch({ type: 'state/hydrate', state: seedState() }),
    }),
    [state, userId, syncError, cloudLoading, migrationOffer],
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
  collection: 'inventory' | 'list' | 'scans' | 'recipes' | 'prefs',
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
