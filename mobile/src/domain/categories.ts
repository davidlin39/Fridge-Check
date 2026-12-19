import type { Category, StorageLocation } from './types';

export interface CategoryMeta {
  label: string;
  /** Ionicons name — kept as a plain string so this module stays RN-free. */
  icon: string;
  /** Badge tint — soft tones that sit well on off-white cards. */
  color: string;
  iconColor: string;
}

export const CATEGORY_META: Record<Category, CategoryMeta> = {
  produce: { label: 'Produce', icon: 'leaf', color: '#E4F2E4', iconColor: '#2D6A4F' },
  dairy: { label: 'Dairy & Eggs', icon: 'nutrition', color: '#FFF3D6', iconColor: '#92680F' },
  meat: { label: 'Meat & Fish', icon: 'fish', color: '#FBE7E0', iconColor: '#B3402F' },
  bakery: { label: 'Bakery', icon: 'cafe', color: '#F4E8D8', iconColor: '#8A5A2B' },
  pantry: { label: 'Pantry', icon: 'archive', color: '#EDE9DF', iconColor: '#6B5E3F' },
  frozen: { label: 'Frozen', icon: 'snow', color: '#DFF0F5', iconColor: '#2E6E8E' },
  beverages: { label: 'Beverages', icon: 'beer', color: '#E7E3F4', iconColor: '#5B4B9E' },
  condiments: { label: 'Condiments', icon: 'flask', color: '#F0EBDA', iconColor: '#8C7A1F' },
  snacks: { label: 'Snacks', icon: 'pizza', color: '#FBE9F0', iconColor: '#A2386B' },
  takeout: { label: 'Takeout', icon: 'fast-food', color: '#FCEBD8', iconColor: '#B85319' },
  other: { label: 'Other', icon: 'basket', color: '#E8E8E4', iconColor: '#5C6660' },
};

/** Stable display order for grouped lists. */
export const CATEGORY_ORDER: Category[] = [
  'produce',
  'dairy',
  'meat',
  'bakery',
  'pantry',
  'frozen',
  'beverages',
  'condiments',
  'snacks',
  'takeout',
  'other',
];

/** Sensible default shelf for a category — used by scans and purchased items. */
export const DEFAULT_LOCATION: Record<Category, StorageLocation> = {
  produce: 'fridge',
  dairy: 'fridge',
  meat: 'fridge',
  bakery: 'pantry',
  pantry: 'pantry',
  frozen: 'freezer',
  beverages: 'fridge',
  condiments: 'fridge',
  snacks: 'pantry',
  takeout: 'fridge',
  other: 'fridge',
};

export function defaultLocationFor(category: Category): StorageLocation {
  return DEFAULT_LOCATION[category];
}

export const UNITS = [
  'count',
  'pack',
  'bunch',
  'can',
  'bottle',
  'dozen',
  'g',
  'kg',
  'oz',
  'lb',
  'ml',
  'l',
  'cup',
  'tbsp',
  'tsp',
  'clove',
  'slice',
] as const;

export const UNIT_LABELS: Record<(typeof UNITS)[number], string> = {
  count: 'pcs',
  pack: 'pack',
  bunch: 'bunch',
  can: 'can',
  bottle: 'bottle',
  dozen: 'dozen',
  g: 'g',
  kg: 'kg',
  oz: 'oz',
  lb: 'lb',
  ml: 'ml',
  l: 'l',
  cup: 'cup',
  tbsp: 'tbsp',
  tsp: 'tsp',
  clove: 'clove',
  slice: 'slice',
};
