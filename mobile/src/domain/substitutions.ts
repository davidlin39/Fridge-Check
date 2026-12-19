/**
 * Offline Intelligent Grocery Substitutions — deterministic local ranking engine.
 *
 * Zero external API calls. Ranks replacements strictly in 4 priority tiers:
 *   1. Same product in a different package size
 *   2. Equivalent product from another brand
 *   3. Similar product within the same category
 *   4. Recipe-compatible alternative
 *
 * Integrates meal-planner cooking context, dietary exclusions, allergen confirmation
 * safeguards, historical prices, purchase history, and accept/reject feedback.
 */

import { SUBSTITUTION_RULES } from '@/data/substitutions';
import { normalizeIngredient } from './personalization';
import { effectivePaidCents, estimateIngredientPrice } from './priceIntelligence';
import type {
  AllergenTag,
  Category,
  CookingContext,
  DietaryPrefs,
  Meal,
  MealPlan,
  PriceHistoryEntry,
  Purchase,
  ReceiptCurrency,
  ShoppingListItem,
  SubstitutionConfidence,
  SubstitutionFeedback,
  SubstitutionTier,
} from './types';

export const TIER_ORDER: Record<SubstitutionTier, number> = {
  'same-product-different-size': 1,
  'equivalent-brand': 2,
  'similar-category': 3,
  'recipe-alternative': 4,
};

export const TIER_LABEL: Record<SubstitutionTier, string> = {
  'same-product-different-size': 'Different package size',
  'equivalent-brand': 'Another brand',
  'similar-category': 'Similar item',
  'recipe-alternative': 'Recipe alternative',
};

export const GENERIC_ALLERGEN_DISCLAIMER =
  'Generic ingredient data cannot guarantee allergen safety — always verify the product label.';

export interface RankedSubstitution {
  id: string;
  originalName: string;
  replacementName: string;
  category: Category;
  tier: SubstitutionTier;
  tierLabel: string;
  /** Scaled shopping list quantity when ratio is known; null when ratio is unknown. */
  suggestedQuantity: number | null;
  ratioNote: string;
  reason: string;
  flavorDiff: string;
  textureDiff: string;
  contextMatches: CookingContext[];
  /** Non-empty warning when the substitution conflicts with a planned meal context. */
  contextWarning?: string;
  potentialAllergens: AllergenTag[];
  /** True when potential allergens exist, allergen info is unknown, or user has allergen restrictions. */
  requiresAllergenConfirmation: boolean;
  allergenNotice: string;
  confidence: SubstitutionConfidence;
  purchasedBefore: boolean;
  historicalPriceCents?: number;
  historicalCurrency?: ReceiptCurrency;
  acceptedCount: number;
  rejectedCount: number;
  score: number;
}

const CONTEXT_KEYWORDS: Record<Exclude<CookingContext, 'general'>, RegExp> = {
  baking: /\b(bake|baked|baking|cake|cookie|muffin|bread|brownie|pastry|pancake|waffle|pie|dough|batter)\b/i,
  pasta: /\b(pasta|penne|rigatoni|spaghetti|linguine|fettuccine|macaroni|lasagna|noodle|carbonara|bolognese|alfredo|marinara|pesto)\b/i,
  sauce: /\b(sauce|gravy|cream|curry|alfredo|bechamel|custard|glaze|dip|dressing|marinade)\b/i,
  soup: /\b(soup|stew|chili|chowder|broth|bisque|ramen|pho|gumbo|curry)\b/i,
  salad: /\b(salad|slaw|bowl|caprese|vinaigrette|greens)\b/i,
  'stir-fry': /\b(stir[- ]?fry|wok|teriyaki|fried rice|saute|sauté|skillet|fajita)\b/i,
  roasting: /\b(roast|roasted|sheet pan|grill|grilled|broil|baked chicken|baked salmon)\b/i,
  breakfast: /\b(breakfast|oatmeal|smoothie|scramble|omelet|omelette|toast|yogurt bowl|granola|cereal)\b/i,
  raw: /\b(raw|fresh|sandwich|wrap|taco|guacamole|salsa|ceviche|snack)\b/i,
};

/**
 * Inspects the user's meal plans and known recipes to infer how an ingredient
 * will be cooked. Returns ['general'] when no planned meal references it.
 */
export function inferCookingContextsForIngredient(
  ingredientName: string,
  mealPlans: MealPlan[] = [],
): { contexts: CookingContext[]; plannedMealNames: string[] } {
  const targetKey = normalizeIngredient(ingredientName);
  if (!targetKey) return { contexts: ['general'], plannedMealNames: [] };

  const plannedMealNames = new Set<string>();
  const detected = new Set<CookingContext>();

  for (const plan of mealPlans) {
    for (const entry of plan.entries) {
      const meal = entry.meal;
      const usesIngredient = meal.ingredients.some((ing) => {
        const k = normalizeIngredient(ing.name);
        return k === targetKey || k.includes(targetKey) || targetKey.includes(k);
      });
      if (!usesIngredient) continue;

      plannedMealNames.add(meal.name);
      if (entry.slot === 'breakfast') detected.add('breakfast');

      const haystack = [
        meal.name,
        meal.description ?? '',
        ...(meal.instructions ?? []),
      ].join(' ');

      for (const [ctx, regex] of Object.entries(CONTEXT_KEYWORDS) as [
        Exclude<CookingContext, 'general'>,
        RegExp,
      ][]) {
        if (regex.test(haystack)) detected.add(ctx);
      }
    }
  }

  return {
    contexts: detected.size > 0 ? [...detected] : ['general'],
    plannedMealNames: [...plannedMealNames],
  };
}

/** Checks whether a replacement violates user dietary exclusions (DietaryPrefs.tags). */
function violatesDietaryPrefs(
  dietaryAttributes: string[],
  allergens: AllergenTag[],
  dietary?: DietaryPrefs,
): boolean {
  if (!dietary) return false;
  const tags = new Set((dietary.tags ?? []).map((r) => r.toLowerCase()));
  if (tags.has('vegan') && !dietaryAttributes.includes('vegan')) return true;
  if (tags.has('vegetarian') && !dietaryAttributes.includes('vegetarian')) return true;
  if (
    (tags.has('gluten-free') || tags.has('gluten free')) &&
    (allergens.includes('wheat') || !dietaryAttributes.includes('gluten-free'))
  ) {
    return true;
  }
  if (
    (tags.has('dairy-free') || tags.has('dairy free')) &&
    (allergens.includes('dairy') || !dietaryAttributes.includes('dairy-free'))
  ) {
    return true;
  }
  if (
    (tags.has('nut-free') || tags.has('nut free')) &&
    (allergens.includes('tree-nuts') ||
      allergens.includes('peanuts') ||
      !dietaryAttributes.includes('nut-free'))
  ) {
    return true;
  }

  return false;
}

export interface FindSubstitutionsOptions {
  priceHistory?: PriceHistoryEntry[];
  purchases?: Purchase[];
  mealPlans?: MealPlan[];
  meals?: Meal[];
  dietary?: DietaryPrefs;
  feedback?: SubstitutionFeedback[];
  /** Include candidates rejected 3+ times (default false). */
  includeHeavilyRejected?: boolean;
}

/**
 * Deterministic offline substitution finder and ranker for a shopping list item.
 */
export function findSubstitutionsForItem(
  item: Pick<ShoppingListItem, 'name' | 'category' | 'quantity'>,
  options: FindSubstitutionsOptions = {},
): RankedSubstitution[] {
  const origKey = normalizeIngredient(item.name);
  if (!origKey) return [];

  const priceHistory = options.priceHistory ?? [];
  const purchases = options.purchases ?? [];
  const feedback = options.feedback ?? [];

  const { contexts, plannedMealNames } = inferCookingContextsForIngredient(
    item.name,
    options.mealPlans,
  );

  // Build quick lookup sets for purchasedBefore & feedback
  const purchasedKeys = new Set<string>([
    ...purchases.map((p) => normalizeIngredient(p.name)),
    ...priceHistory.map((p) => normalizeIngredient(p.normalizedName || p.itemName)),
  ]);

  const feedbackMap = new Map<string, SubstitutionFeedback>();
  for (const fb of feedback) {
    if (fb.originalNormalized === origKey) {
      feedbackMap.set(fb.replacementNormalized, fb);
    }
  }

  const hasAllergenRestrictions = (options.dietary?.tags ?? []).some((r) =>
    /gluten|dairy|nut|peanut|soy|egg|shellfish|fish|sesame/i.test(r),
  );

  const candidates: RankedSubstitution[] = [];
  const seenReplacementKeys = new Set<string>();

  const latestPriceFor = (
    nameKey: string,
    predicate?: (e: PriceHistoryEntry) => boolean,
  ): { cents?: number; currency?: ReceiptCurrency } => {
    const matching = priceHistory.filter(
      (e) =>
        normalizeIngredient(e.normalizedName || e.itemName) === nameKey &&
        (!predicate || predicate(e)),
    );
    const est = estimateIngredientPrice(matching);
    return est ? { cents: est.latestUnitCents, currency: est.currency } : {};
  };

  // Enforce dietary exclusions on historical brand/size candidates too (never bypass dairy-free, vegan, etc.)
  const itemViolatesDiet = violatesDietaryPrefs([], ['unknown'], options.dietary);

  // ── Tier 1: Same product in a different package size (from user's price history) ──
  const sameItemHistory = itemViolatesDiet
    ? []
    : priceHistory.filter(
        (e) => normalizeIngredient(e.normalizedName || e.itemName) === origKey,
      );
  const seenSizes = new Set<string>();
  for (const entry of sameItemHistory) {
    if (!entry.packageSize || !entry.unit || entry.unit === 'item') continue;
    const sizeLabel = `${entry.packageSize} ${entry.unit}`;
    if (seenSizes.has(sizeLabel)) continue;
    seenSizes.add(sizeLabel);
    const repName = `${item.name} (${sizeLabel} pack)`;
    const repKey = normalizeIngredient(repName);
    if (seenReplacementKeys.has(repKey)) continue;
    seenReplacementKeys.add(repKey);

    const fb = feedbackMap.get(repKey);
    const cents = Math.round(effectivePaidCents(entry) / Math.max(1, entry.quantity ?? 1));
    candidates.push({
      id: `tier1:${repKey}`,
      originalName: item.name,
      replacementName: repName,
      category: item.category,
      tier: 'same-product-different-size',
      tierLabel: TIER_LABEL['same-product-different-size'],
      suggestedQuantity: null,
      ratioNote: `Check package size (${sizeLabel}) against needed quantity`,
      reason: `Same product in a ${sizeLabel} package you've purchased before.`,
      flavorDiff: 'Identical product',
      textureDiff: 'Identical product',
      contextMatches: contexts,
      potentialAllergens: ['unknown'],
      requiresAllergenConfirmation: true,
      allergenNotice: GENERIC_ALLERGEN_DISCLAIMER,
      confidence: 'high',
      purchasedBefore: true,
      historicalPriceCents: cents > 0 ? cents : undefined,
      historicalCurrency: cents > 0 ? entry.currency : undefined,
      acceptedCount: fb?.acceptedCount ?? 0,
      rejectedCount: fb?.rejectedCount ?? 0,
      score: 100,
    });
  }

  // ── Tier 2: Equivalent product from another brand (from user's price history) ──
  const seenBrands = new Set<string>();
  for (const entry of sameItemHistory) {
    const brand = entry.brand?.trim();
    if (!brand) continue;
    const brandNorm = brand.toLowerCase();
    if (seenBrands.has(brandNorm)) continue;
    seenBrands.add(brandNorm);
    const repName = `${brand} ${item.name}`;
    const repKey = normalizeIngredient(repName);
    if (seenReplacementKeys.has(repKey)) continue;
    seenReplacementKeys.add(repKey);

    const fb = feedbackMap.get(repKey);
    const cents = Math.round(effectivePaidCents(entry) / Math.max(1, entry.quantity ?? 1));
    candidates.push({
      id: `tier2:${repKey}`,
      originalName: item.name,
      replacementName: repName,
      category: item.category,
      tier: 'equivalent-brand',
      tierLabel: TIER_LABEL['equivalent-brand'],
      suggestedQuantity: Math.max(1, item.quantity),
      ratioNote: '1:1 equivalent brand',
      reason: `Equivalent ${item.name} from ${brand} based on your past purchases.`,
      flavorDiff: 'Minor brand-to-brand variation',
      textureDiff: 'Equivalent',
      contextMatches: contexts,
      potentialAllergens: ['unknown'],
      requiresAllergenConfirmation: true,
      allergenNotice: GENERIC_ALLERGEN_DISCLAIMER,
      confidence: 'high',
      purchasedBefore: true,
      historicalPriceCents: cents > 0 ? cents : undefined,
      historicalCurrency: cents > 0 ? entry.currency : undefined,
      acceptedCount: fb?.acceptedCount ?? 0,
      rejectedCount: fb?.rejectedCount ?? 0,
      score: 90,
    });
  }

  // ── Tier 3 & Tier 4: Curated offline substitution database ──
  const matchingRules = SUBSTITUTION_RULES.filter((rule) => {
    const ruleKey = normalizeIngredient(rule.original);
    return (
      ruleKey === origKey ||
      origKey.includes(ruleKey) ||
      (ruleKey.length >= 4 && ruleKey.includes(origKey))
    );
  });

  for (const rule of matchingRules) {
    const repKey = normalizeIngredient(rule.replacement);
    if (!repKey || repKey === origKey || seenReplacementKeys.has(repKey)) continue;

    // Respect user dietary exclusions
    if (
      violatesDietaryPrefs(
        rule.dietaryAttributes,
        rule.potentialAllergens,
        options.dietary,
      )
    ) {
      continue;
    }

    const fb = feedbackMap.get(repKey);
    const acceptedCount = fb?.acceptedCount ?? 0;
    const rejectedCount = fb?.rejectedCount ?? 0;
    if (!options.includeHeavilyRejected && rejectedCount >= 3 && acceptedCount === 0) {
      continue;
    }

    seenReplacementKeys.add(repKey);

    const matchedContexts = contexts.filter((c) => rule.cookingContexts.includes(c));
    const avoidedContexts = contexts.filter((c) => rule.avoidContexts?.includes(c));
    const hasConflict = avoidedContexts.length > 0;

    // Context-aware explanation
    let contextWarning: string | undefined;
    if (hasConflict) {
      const mealPart =
        plannedMealNames.length > 0 ? ` (${plannedMealNames.slice(0, 2).join(', ')})` : '';
      contextWarning = `Not recommended for ${avoidedContexts.join('/')} recipes${mealPart} — texture or heat behavior differs.`;
    }

    const reasonParts: string[] = [];
    if (plannedMealNames.length > 0 && !hasConflict) {
      reasonParts.push(`Works well for planned ${plannedMealNames[0]}`);
    } else if (!hasConflict) {
      reasonParts.push(
        rule.tier === 'similar-category'
          ? `Close substitute in ${rule.category}`
          : `Recipe-compatible alternative`,
      );
    }
    if (rule.flavorDiff) reasonParts.push(rule.flavorDiff);

    const hasUnknownAllergens = rule.potentialAllergens.includes('unknown');
    const requiresAllergenConfirmation =
      hasUnknownAllergens || rule.potentialAllergens.length > 0 || hasAllergenRestrictions;

    const allergenNotice = hasUnknownAllergens
      ? `Allergen status unknown for packaged ${rule.replacement}. ${GENERIC_ALLERGEN_DISCLAIMER}`
      : rule.potentialAllergens.length > 0
        ? `May contain: ${rule.potentialAllergens.join(', ')}. ${GENERIC_ALLERGEN_DISCLAIMER}`
        : GENERIC_ALLERGEN_DISCLAIMER;

    const suggestedQuantity =
      rule.quantityRatio !== null
        ? Math.max(0.25, Math.round(Math.max(1, item.quantity) * rule.quantityRatio * 10) / 10)
        : null;

    const purchasedBefore = purchasedKeys.has(repKey);
    const priceInfo = latestPriceFor(repKey);

    // Deterministic intra-tier score: confidence + context fit + user feedback + purchasedBefore
    const confScore = rule.confidence === 'high' ? 30 : rule.confidence === 'medium' ? 20 : 10;
    const contextScore = hasConflict ? -40 : matchedContexts.length > 0 ? 15 : 0;
    const feedbackScore = acceptedCount * 12 - rejectedCount * 15;
    const purchaseBonus = purchasedBefore ? 6 : 0;

    candidates.push({
      id: `${rule.tier}:${repKey}`,
      originalName: item.name,
      replacementName: rule.replacement,
      category: rule.category,
      tier: rule.tier,
      tierLabel: TIER_LABEL[rule.tier],
      suggestedQuantity,
      ratioNote: rule.ratioNote,
      reason: reasonParts.join(' · '),
      flavorDiff: rule.flavorDiff,
      textureDiff: rule.textureDiff,
      contextMatches: matchedContexts,
      contextWarning,
      potentialAllergens: rule.potentialAllergens,
      requiresAllergenConfirmation,
      allergenNotice,
      confidence: hasConflict ? 'low' : rule.confidence,
      purchasedBefore,
      historicalPriceCents: priceInfo.cents,
      historicalCurrency: priceInfo.currency,
      acceptedCount,
      rejectedCount,
      score: confScore + contextScore + feedbackScore + purchaseBonus,
    });
  }

  // Strict priority ordering:
  // 1) Non-conflicting before context-conflicting
  // 2) Tier 1 -> Tier 2 -> Tier 3 -> Tier 4
  // 3) Higher deterministic score (feedback, confidence, context fit, purchased before)
  candidates.sort((a, b) => {
    const aConflict = a.contextWarning ? 1 : 0;
    const bConflict = b.contextWarning ? 1 : 0;
    if (aConflict !== bConflict) return aConflict - bConflict;

    const tierDiff = TIER_ORDER[a.tier] - TIER_ORDER[b.tier];
    if (tierDiff !== 0) return tierDiff;

    if (b.score !== a.score) return b.score - a.score;
    return a.replacementName.localeCompare(b.replacementName);
  });

  return candidates;
}

/**
 * Pure helper to record a user's accept or reject decision for a substitution pair.
 */
export function recordSubstitutionDecision(
  existing: SubstitutionFeedback[],
  params: {
    id: string;
    originalName: string;
    replacementName: string;
    decision: 'accepted' | 'rejected';
    nowIso?: string;
  },
): SubstitutionFeedback[] {
  const origKey = normalizeIngredient(params.originalName);
  const repKey = normalizeIngredient(params.replacementName);
  if (!origKey || !repKey) return existing;
  const nowIso = params.nowIso ?? new Date().toISOString();

  const idx = existing.findIndex(
    (f) => f.originalNormalized === origKey && f.replacementNormalized === repKey,
  );

  if (idx >= 0) {
    const prev = existing[idx];
    const updated: SubstitutionFeedback = {
      ...prev,
      acceptedCount: prev.acceptedCount + (params.decision === 'accepted' ? 1 : 0),
      rejectedCount: prev.rejectedCount + (params.decision === 'rejected' ? 1 : 0),
      lastDecision: params.decision,
      updatedAt: nowIso,
    };
    return existing.map((f, i) => (i === idx ? updated : f));
  }

  return [
    ...existing,
    {
      id: params.id,
      originalNormalized: origKey,
      replacementNormalized: repKey,
      acceptedCount: params.decision === 'accepted' ? 1 : 0,
      rejectedCount: params.decision === 'rejected' ? 1 : 0,
      lastDecision: params.decision,
      updatedAt: nowIso,
    },
  ];
}
