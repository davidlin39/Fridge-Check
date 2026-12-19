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
  Unit,
} from './types';

export interface ItemSuggestion {
  /** normalizeIngredient() key — dedupe/lookup anchor. */
  key: string;
  name: string;
  category: Category;
  unit: Unit;
  /** Typical buy-again amount when known, else 1. */
  quantity: number;
  /** True when learned from the user's own data (not the staples list). */
  personal: boolean;
}

interface Entry {
  name?: string;
  category?: Category;
  unit?: Unit;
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
    e.unit ??= p.preferredUnit;
    e.quantity ??= p.preferredQuantity;
  }
  for (const it of args.inventory) {
    const e = entry(it.name, true);
    if (!e) continue;
    e.name ??= it.name;
    e.category ??= it.category;
    e.unit ??= it.unit;
    e.quantity ??= Math.max(1, it.lowAt + 1 - it.quantity);
  }
  // Purchases are appended chronologically — newest first wins.
  for (const p of [...args.purchases].reverse()) {
    const e = entry(p.name, true);
    if (!e) continue;
    e.name ??= p.name;
    e.category ??= p.category;
    e.unit ??= p.unit;
    e.quantity ??= Math.max(1, p.quantity);
  }
  for (const s of args.scans) {
    for (const d of s.detections) {
      const e = entry(d.name, true);
      if (!e) continue;
      e.name ??= d.name;
      e.category ??= d.category;
      e.unit ??= d.unit;
      if (e.quantity === undefined && d.quantity !== null) {
        e.quantity = Math.max(1, d.quantity);
      }
    }
  }
  for (const m of args.savedRecipes) {
    for (const ing of m.ingredients) {
      const e = entry(ing.name, true);
      if (!e) continue;
      e.name ??= ing.name;
      e.category ??= ing.category;
      e.unit ??= ing.unit;
      e.quantity ??= Math.max(1, ing.quantity);
    }
  }
  for (const s of COMMON_STAPLES) {
    const e = entry(s.name, false);
    if (!e) continue;
    e.name ??= s.name;
    e.category ??= s.category;
    e.unit ??= s.unit;
  }

  return [...map.entries()]
    .map(([key, e]) => ({
      key,
      name: e.name ?? key,
      category: e.category ?? 'other',
      unit: e.unit ?? 'count',
      quantity: e.quantity ?? 1,
      personal: e.personal,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Ranked matches for a partially-typed name. Prefix matches first, then
 * the user's own items before generic staples, then alphabetical.
 */
export function autocomplete(
  catalog: ItemSuggestion[],
  query: string,
  limit = 6,
): ItemSuggestion[] {
  const q = normalizeName(query);
  if (!q) return [];
  return catalog
    .map((s) => {
      const n = normalizeName(s.name);
      const prefix = n.startsWith(q) || s.key.startsWith(q);
      const match = prefix || n.includes(q) || s.key.includes(q);
      return match ? { s, prefix } : null;
    })
    .filter((r): r is { s: ItemSuggestion; prefix: boolean } => r !== null)
    .sort(
      (a, b) =>
        Number(b.prefix) - Number(a.prefix) ||
        Number(b.s.personal) - Number(a.s.personal) ||
        a.s.name.localeCompare(b.s.name),
    )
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
  unit: Unit;
  quantity?: number;
}

interface InferenceRule {
  category: Category;
  unit: Unit;
  patterns: RegExp[];
}

const UNIT_CUES: { unit: Unit; pattern: RegExp }[] = [
  { unit: 'dozen', pattern: /\bdozen\b/ },
  { unit: 'can', pattern: /\b(canned|can of)\b/ },
  { unit: 'bottle', pattern: /\b(bottled|bottle of)\b/ },
  { unit: 'bunch', pattern: /\bbunch\b/ },
  { unit: 'slice', pattern: /\bsliced?\b/ },
  { unit: 'clove', pattern: /\bcloves?\b/ },
  { unit: 'pack', pattern: /\b(pack|bag|box|carton|tub|container)\b/ },
];

/** Ordered most-specific first so e.g. "leftover chicken" → takeout, "frozen berries" → frozen. */
const INFERENCE_RULES: InferenceRule[] = [
  {
    category: 'takeout',
    unit: 'pack',
    patterns: [
      /\b(takeout|take-out|take out|leftovers?|to-go|delivery|bento|dim sum)\b/,
      /\b(pad thai|fried rice|lo mein|chow mein|sushi|sashimi|ramen|pho|poke|bibimbap)\b/,
      /\b(dumplings?|gyoza|spring rolls?|egg rolls?|general tso|orange chicken|teriyaki chicken|tikka|korma|biryani|curry)\b/,
      /\b(wings?|nuggets?|fries|shawarma|falafel|gyro|kebab|chipotle|panera|sweetgreen|cava|panda express)\b/,
    ],
  },
  {
    category: 'takeout',
    unit: 'count',
    patterns: [
      /\b(pizza|burritos?|quesadillas?|enchiladas?|tacos?|burgers?|cheeseburgers?|sandwiches?|subs?|wraps?|boba|bubble tea)\b/,
    ],
  },
  {
    category: 'frozen',
    unit: 'pack',
    patterns: [
      /\b(frozen|ice cream|gelato|sorbet|popsicles?|waffles?|tater tots|edamame)\b/,
    ],
  },
  {
    category: 'condiments',
    unit: 'bottle',
    patterns: [
      /\b(sauce|ketchup|mustard|mayo|mayonnaise|vinegar|oil|dressing|sriracha|salsa|pesto|relish|ranch|honey|syrup|jam|jelly|marmalade|tahini|miso|hoisin|worcestershire|bbq)\b/,
    ],
  },
  {
    category: 'pantry',
    unit: 'pack',
    patterns: [/\b(peanut butter|almond butter|cashew butter|sunflower butter|nut butter)\b/],
  },
  {
    category: 'dairy',
    unit: 'dozen',
    patterns: [/\beggs?\b/],
  },
  {
    category: 'dairy',
    unit: 'bottle',
    patterns: [
      /\b(milk|oat milk|almond milk|soy milk|coconut milk|cream|half and half|kefir|buttermilk)\b/,
    ],
  },
  {
    category: 'dairy',
    unit: 'pack',
    patterns: [
      /\b(yogurt|cheese|cheddar|mozzarella|parmesan|feta|brie|gouda|ricotta|butter|sour cream|ghee)\b/,
    ],
  },
  {
    category: 'beverages',
    unit: 'can',
    patterns: [
      /\b(soda|cola|coke|pepsi|sprite|seltzer|sparkling water|la croix|beer|cider|energy drink|red bull)\b/,
    ],
  },
  {
    category: 'beverages',
    unit: 'bottle',
    patterns: [
      /\b(juice|water|lemonade|iced tea|kombucha|wine|cold brew|smoothie|gatorade)\b/,
    ],
  },
  {
    category: 'beverages',
    unit: 'pack',
    patterns: [/\b(coffee|tea|matcha|espresso|chai)\b/],
  },
  {
    category: 'meat',
    unit: 'pack',
    patterns: [
      /\b(chicken|beef|steak|pork|turkey|lamb|bacon|sausage|ham|salami|prosciutto|salmon|tuna|shrimp|cod|tilapia|crab|lobster|fish|tofu|tempeh)\b/,
    ],
  },
  {
    category: 'bakery',
    unit: 'count',
    patterns: [/\b(baguettes?|croissants?|muffins?|donuts?|doughnuts?|pastries|pastry|cakes?|pies?)\b/],
  },
  {
    category: 'bakery',
    unit: 'pack',
    patterns: [
      /\b(bread|sourdough|bagels?|tortillas?|pita|naan|buns?|rolls?|brioche)\b/,
    ],
  },
  {
    category: 'snacks',
    unit: 'pack',
    patterns: [
      /\b(chips?|crackers?|pretzels?|popcorn|cookies?|chocolate|candy|granola bars?|protein bars?|trail mix|nuts?|almonds?|cashews?|walnuts?|pistachios?|peanuts?|hummus|guacamole|dip|jerky|gummies|brownies?)\b/,
    ],
  },
  {
    category: 'pantry',
    unit: 'can',
    patterns: [
      /\b(beans?|chickpeas?|lentils?|soup|broth|stock|tomato paste|diced tomatoes?|crushed tomatoes?)\b/,
    ],
  },
  {
    category: 'pantry',
    unit: 'pack',
    patterns: [
      /\b(rice|pasta|spaghetti|penne|macaroni|noodles?|flour|sugar|oats?|oatmeal|cereal|granola|quinoa|couscous|peanut butter|almond butter|salt|spice|cumin|paprika|cinnamon|oregano|baking soda|baking powder|yeast|cornstarch|breadcrumbs|panko)\b/,
    ],
  },
  {
    category: 'produce',
    unit: 'bunch',
    patterns: [
      /\b(spinach|kale|lettuce|arugula|cilantro|parsley|basil|mint|scallions?|green onions?|broccoli|asparagus|celery|bok choy|chard|collards?|dill|thyme|rosemary|chives)\b/,
    ],
  },
  {
    category: 'produce',
    unit: 'clove',
    patterns: [/\bgarlic\b/],
  },
  {
    category: 'produce',
    unit: 'pack',
    patterns: [
      /\b(berries|berry|strawberries|strawberry|blueberries|blueberry|raspberries|raspberry|blackberries|blackberry|grapes?|cherries|cherry|mushrooms?|salad|sprouts?)\b/,
    ],
  },
  {
    category: 'produce',
    unit: 'count',
    patterns: [
      /\b(apples?|bananas?|oranges?|lemons?|limes?|avocados?|onions?|potatoes?|potato|carrots?|cucumbers?|peppers?|jalapenos?|zucchini|squash|eggplants?|corn|peaches?|pears?|plums?|mangos?|mangoes|pineapples?|watermelons?|melons?|kiwis?|cabbage|cauliflower|radishes?|beets?|ginger|tomatoes?|tomato)\b/,
    ],
  },
];

/**
 * Infers likely category and unit for a typed item name. Checks the user's
 * known catalog first, then falls back to keyword heuristics. Returns null
 * when no rule matches so callers can keep their default.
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
        unit: known.unit,
        quantity: known.quantity,
      };
    }
  }

  const cueUnit = UNIT_CUES.find((c) => c.pattern.test(normalized))?.unit;

  for (const rule of INFERENCE_RULES) {
    if (rule.patterns.some((p) => p.test(normalized))) {
      return {
        category: rule.category,
        unit: cueUnit ?? rule.unit,
      };
    }
  }

  if (cueUnit) {
    return { category: 'other', unit: cueUnit };
  }

  return null;
}
