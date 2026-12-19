/**
 * Autofill for manual entry: builds a catalog of grocery items the app
 * already knows about — preferences, inventory, purchases, scans, saved
 * recipe ingredients — topped up with COMMON_STAPLES, then ranks matches
 * for a partially-typed name.
 *
 * Pure functions — deterministic, offline, unit-testable.
 */

import { normalizeName } from './inventory';
import { COMMON_STAPLES, normalizeIngredient } from './personalization';
import type {
  Category,
  IngredientPreference,
  InventoryItem,
  Meal,
  Purchase,
  ScanRecord,
} from './types';

export interface ItemSuggestion {
  /** normalizeIngredient() key — dedupe/lookup anchor. */
  key: string;
  name: string;
  category: Category;
  /** Typical buy-again amount when known, else 1. */
  quantity: number;
  /** True when learned from the user's own data (not the staples list). */
  personal: boolean;
}

interface Entry {
  name?: string;
  category?: Category;
  quantity?: number;
  personal: boolean;
}

/**
 * One suggestion per known ingredient. Fields fill in precedence order —
 * explicit preferences first, then the user's own records (inventory,
 * newest purchase, scan sightings, recipe ingredients), then the generic
 * staples list for anything still unknown.
 */
export function knownItems(args: {
  inventory: InventoryItem[];
  purchases: Purchase[];
  scans: ScanRecord[];
  savedRecipes: Meal[];
  preferences: IngredientPreference[];
}): ItemSuggestion[] {
  const map = new Map<string, Entry>();
  const entry = (name: string, personal: boolean): Entry | undefined => {
    const key = normalizeIngredient(name);
    if (!key) return undefined;
    let e = map.get(key);
    if (!e) {
      e = { personal };
      map.set(key, e);
    }
    e.personal ||= personal;
    return e;
  };

  for (const p of args.preferences) {
    const e = entry(p.displayName, true);
    if (!e) continue;
    e.name ??= p.displayName;
    e.quantity ??= p.preferredQuantity;
  }
  for (const it of args.inventory) {
    const e = entry(it.name, true);
    if (!e) continue;
    e.name ??= it.name;
    e.category ??= it.category;
    e.quantity ??= Math.max(1, it.lowAt + 1 - it.quantity);
  }
  // Purchases are appended chronologically — newest first wins.
  for (const p of [...args.purchases].reverse()) {
    const e = entry(p.name, true);
    if (!e) continue;
    e.name ??= p.name;
    e.category ??= p.category;
    e.quantity ??= Math.max(1, p.quantity);
  }
  for (const s of args.scans) {
    for (const d of s.detections) {
      const e = entry(d.name, true);
      if (!e) continue;
      e.name ??= d.name;
      e.category ??= d.category;
      if (d.quantity && d.quantity > 0) e.quantity ??= d.quantity;
    }
  }
  for (const m of args.savedRecipes) {
    for (const ing of m.ingredients) {
      const e = entry(ing.name, true);
      if (!e) continue;
      e.name ??= ing.name;
      e.category ??= ing.category;
    }
  }
  for (const s of COMMON_STAPLES) {
    const e = entry(s.name, false);
    if (!e) continue;
    e.name ??= s.name;
    e.category ??= s.category;
  }

  return [...map.entries()].map(([key, e]) => ({
    key,
    name: e.name ?? key,
    category: e.category ?? 'other',
    quantity: e.quantity ?? 1,
    personal: e.personal,
  }));
}

/**
 * Ranks suggestions for a typed query: prefix match beats substring match,
 * personal history beats generic staples, shorter names break ties.
 */
export function autocomplete(
  catalog: ItemSuggestion[],
  query: string,
  limit = 5,
): ItemSuggestion[] {
  const q = normalizeName(query);
  if (!q) return [];
  const scored: { s: ItemSuggestion; rank: number }[] = [];
  for (const s of catalog) {
    const n = normalizeName(s.name);
    const idx = n.indexOf(q);
    if (idx === -1) continue;
    const prefix = idx === 0 ? 0 : n.includes(` ${q}`) ? 1 : 2;
    scored.push({ s, rank: prefix * 10 + (s.personal ? 0 : 1) });
  }
  return scored
    .sort((a, b) => a.rank - b.rank || a.s.name.length - b.s.name.length)
    .slice(0, limit)
    .map((r) => r.s);
}

/** Catalog entry whose normalized key exactly matches the typed name. */
export function exactMatch(
  catalog: ItemSuggestion[],
  name: string,
): ItemSuggestion | undefined {
  const key = normalizeIngredient(name);
  return key ? catalog.find((s) => s.key === key) : undefined;
}

export interface InferredItemDefaults {
  category: Category;
  quantity?: number;
}

interface InferenceRule {
  category: Category;
  patterns: RegExp[];
}

/** Ordered most-specific first so e.g. "leftover chicken" → takeout, "frozen berries" → frozen. */
const INFERENCE_RULES: InferenceRule[] = [
  {
    category: 'takeout',
    patterns: [
      /\b(takeout|take-out|take out|leftovers?|to-go|delivery|bento|dim sum)\b/,
      /\b(pad thai|fried rice|lo mein|chow mein|sushi|sashimi|ramen|pho|poke|bibimbap)\b/,
      /\b(dumplings?|gyoza|spring rolls?|egg rolls?|general tso|orange chicken|teriyaki chicken|tikka|korma|biryani|curry)\b/,
      /\b(wings?|nuggets?|fries|shawarma|falafel|gyro|kebab|chipotle|panera|sweetgreen|cava|panda express)\b/,
      /\b(pizza|burritos?|quesadillas?|enchiladas?|tacos?|burgers?|cheeseburgers?|sandwiches?|subs?|wraps?|boba|bubble tea)\b/,
    ],
  },
  {
    category: 'frozen',
    patterns: [
      /\b(frozen|ice cream|gelato|sorbet|popsicles?|waffles?|tater tots|edamame)\b/,
    ],
  },
  {
    category: 'condiments',
    patterns: [
      /\b(sauce|ketchup|mustard|mayo|mayonnaise|vinegar|oil|dressing|sriracha|salsa|pesto|relish|ranch|honey|syrup|jam|jelly|marmalade|tahini|miso|hoisin|worcestershire|bbq)\b/,
    ],
  },
  {
    category: 'pantry',
    patterns: [/\b(peanut butter|almond butter|cashew butter|sunflower butter|nut butter)\b/],
  },
  {
    category: 'dairy',
    patterns: [
      /\beggs?\b/,
      /\b(milk|oat milk|almond milk|soy milk|coconut milk|cream|half and half|kefir|buttermilk)\b/,
      /\b(yogurt|cheese|cheddar|mozzarella|parmesan|feta|brie|gouda|ricotta|butter|sour cream|ghee)\b/,
    ],
  },
  {
    category: 'beverages',
    patterns: [
      /\b(soda|cola|coke|pepsi|sprite|seltzer|sparkling water|la croix|beer|cider|energy drink|red bull)\b/,
      /\b(juice|water|lemonade|iced tea|kombucha|wine|cold brew|smoothie|gatorade)\b/,
      /\b(coffee|tea|matcha|espresso|chai)\b/,
    ],
  },
  {
    category: 'meat',
    patterns: [
      /\b(chicken|beef|steak|pork|turkey|lamb|bacon|sausage|ham|salami|prosciutto|salmon|tuna|shrimp|cod|tilapia|crab|lobster|fish|tofu|tempeh)\b/,
    ],
  },
  {
    category: 'bakery',
    patterns: [
      /\b(baguettes?|croissants?|muffins?|donuts?|doughnuts?|pastries|pastry|cakes?|pies?)\b/,
      /\b(bread|sourdough|bagels?|tortillas?|pita|naan|buns?|rolls?|brioche)\b/,
    ],
  },
  {
    category: 'snacks',
    patterns: [
      /\b(chips?|crackers?|pretzels?|popcorn|cookies?|chocolate|candy|granola bars?|protein bars?|trail mix|nuts?|almonds?|cashews?|walnuts?|pistachios?|peanuts?|hummus|guacamole|dip|jerky|gummies|brownies?)\b/,
    ],
  },
  {
    category: 'pantry',
    patterns: [
      /\b(beans?|chickpeas?|lentils?|soup|broth|stock|tomato paste|diced tomatoes?|crushed tomatoes?)\b/,
      /\b(rice|pasta|spaghetti|penne|macaroni|noodles?|flour|sugar|oats?|oatmeal|cereal|granola|quinoa|couscous|salt|spice|cumin|paprika|cinnamon|oregano|baking soda|baking powder|yeast|cornstarch|breadcrumbs|panko)\b/,
    ],
  },
  {
    category: 'produce',
    patterns: [
      /\b(spinach|kale|lettuce|arugula|cilantro|parsley|basil|mint|scallions?|green onions?|broccoli|asparagus|celery|bok choy|chard|collards?|dill|thyme|rosemary|chives|garlic)\b/,
      /\b(berries|berry|strawberries|strawberry|blueberries|blueberry|raspberries|raspberry|blackberries|blackberry|grapes?|cherries|cherry|mushrooms?|salad|sprouts?)\b/,
      /\b(apples?|bananas?|oranges?|lemons?|limes?|avocados?|onions?|potatoes?|potato|carrots?|cucumbers?|peppers?|jalapenos?|zucchini|squash|eggplants?|corn|peaches?|pears?|plums?|mangos?|mangoes|pineapples?|watermelons?|melons?|kiwis?|cabbage|cauliflower|radishes?|beets?|ginger|tomatoes?|tomato)\b/,
    ],
  },
];

/**
 * Infers likely category for a typed item name. Checks the user's known
 * catalog first, then falls back to keyword heuristics. Returns null when
 * no rule matches so callers can keep their default.
 */
export function inferItemDefaults(
  name: string,
  catalog?: ItemSuggestion[],
): InferredItemDefaults | null {
  const normalized = normalizeName(name);
  if (!normalized) return null;

  if (catalog) {
    const known = exactMatch(catalog, name);
    if (known) {
      return {
        category: known.category,
        quantity: known.quantity,
      };
    }
  }

  for (const rule of INFERENCE_RULES) {
    if (rule.patterns.some((p) => p.test(normalized))) {
      return { category: rule.category };
    }
  }

  return null;
}
