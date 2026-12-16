/**
 * Central app store: useReducer + context, hydrated from and persisted to
 * AsyncStorage. Action shapes mirror future API operations so the swap to
 * remote persistence stays a store-level change, not a UI rewrite.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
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
  Purchase,
  ScanRecord,
  ShoppingListItem,
} from '@/domain/types';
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

let idCounter = 0;
const genId = () => `id-${Date.now().toString(36)}-${(idCounter++).toString(36)}`;

const STORAGE_KEY = 'fridgecheck/state/v1';

export interface AppState {
  inventory: InventoryItem[];
  shoppingList: ShoppingListItem[];
  scans: ScanRecord[];
  purchases: Purchase[];
}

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
  | { type: 'list/clearChecked' }
  | {
      type: 'scan/record';
      source: ScanRecord['source'];
      detections: DetectedItem[];
      imageUri?: string;
    };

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
      const { remaining, checked } = clearChecked(state.shoppingList);
      // Purchased items move into inventory; purchases are recorded for
      // future habit predictions.
      let inventory = state.inventory;
      const purchases: Purchase[] = checked.map((it) => {
        inventory = addInventoryItem(
          inventory,
          {
            name: it.name,
            category: it.category,
            quantity: it.quantity,
            unit: it.unit,
            location: defaultLocationFor(it.category),
            staple: false,
          },
          genId,
        );
        return {
          id: genId(),
          name: it.name,
          category: it.category,
          purchasedAt: new Date().toISOString(),
        };
      });
      return { ...state, inventory, shoppingList: remaining, purchases: [...state.purchases, ...purchases] };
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
    default:
      return state;
  }
}

const seedState: AppState = {
  inventory: SEED_INVENTORY,
  shoppingList: SEED_SHOPPING_LIST,
  scans: SEED_SCANS,
  purchases: SEED_PURCHASES,
};

export interface AppStore {
  state: AppState;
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
  /** Restores seed data (settings screen). */
  resetData: () => void;
}

const StoreContext = createContext<AppStore | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, seedState);
  const [ready, setReady] = useState(false);
  const hydrated = useRef(false);

  // Hydrate once from AsyncStorage; fall back to seed data.
  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (cancelled || !raw) return;
        const parsed = JSON.parse(raw) as Partial<AppState>;
        dispatch({
          type: 'state/hydrate',
          state: {
            inventory: parsed.inventory ?? [],
            shoppingList: parsed.shoppingList ?? [],
            scans: parsed.scans ?? [],
            purchases: parsed.purchases ?? [],
          },
        });
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) {
          hydrated.current = true;
          setReady(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist on every change after hydration.
  useEffect(() => {
    if (!hydrated.current) return;
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state)).catch(() => {});
  }, [state]);

  const store = useMemo<AppStore>(
    () => ({
      state,
      addItem: (draft) => dispatch({ type: 'inventory/add', draft }),
      updateItem: (id, patch) => dispatch({ type: 'inventory/update', id, patch }),
      removeItem: (id) => dispatch({ type: 'inventory/remove', id }),
      adjustItemQuantity: (id, delta) => dispatch({ type: 'inventory/adjust', id, delta }),
      addListItem: (draft) => dispatch({ type: 'list/add', draft }),
      addListItems: (drafts) => dispatch({ type: 'list/addMany', drafts }),
      toggleChecked: (id) => dispatch({ type: 'list/toggle', id }),
      adjustListQuantity: (id, delta) => dispatch({ type: 'list/adjust', id, delta }),
      removeListItem: (id) => dispatch({ type: 'list/remove', id }),
      clearPurchased: () => dispatch({ type: 'list/clearChecked' }),
      confirmDetections: (source, detections, imageUri) => {
        dispatch({ type: 'scan/record', source, detections, imageUri });
        dispatch({ type: 'inventory/addMany', drafts: detectionsToDrafts(detections) });
      },
      resetData: () => dispatch({ type: 'state/hydrate', state: seedState }),
    }),
    [state],
  );

  return (
    <StoreContext.Provider value={store}>
      {ready ? children : <LoadingView />}
    </StoreContext.Provider>
  );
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
