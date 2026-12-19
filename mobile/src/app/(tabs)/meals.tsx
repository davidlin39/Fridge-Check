/**
 * Meals — three sections:
 *   Discover    — dish search (catalog → AI generation), screenshot import,
 *                 "cook with what you have" suggestions + filters
 *   My Recipes  — saved recipes + AI-generated recipe cache
 *   Planner     — this week's plan preview → /planner
 *
 * Selecting any recipe opens the detail card: description, times, servings
 * stepper, per-ingredient availability (have/partial/missing/uncertain),
 * instructions, save, add-missing, add-to-plan, mark-as-cooked.
 */

import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { CategoryIcon } from '@/components/category-icon';
import { CookConfirm } from '@/components/cook-confirm';
import { PlanPicker } from '@/components/plan-picker';
import { RecipeInstructions } from '@/components/recipe-instructions';
import { Screen } from '@/components/screen';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { mealImage } from '@/data/food-images';
import { UNIT_LABELS } from '@/domain/categories';
import {
  displayQty,
  ingredientKey,
  mealAvailability,
  type Availability,
} from '@/domain/matching';
import {
  MEAL_CATALOG,
  resolveMeal,
  scaleMeal,
} from '@/domain/meals';
import {
  DAY_LABELS,
  FILTER_LABELS,
  mealTotalMinutes,
  planForWeek,
  rankCookable,
  weekStartMonday,
  type CookableFilter,
} from '@/domain/planner';
import { ingredientKeysOnList, toDraft } from '@/domain/shoppingList';
import { ensureAiConsent } from '@/lib/consent';
import { alertDialog } from '@/lib/dialogs';
import { ApiError } from '@/lib/api';
import { recentRecipes, recordView } from '@/lib/recents';
import { recognizer } from '@/services/recognition';
import { cachedRecipes, generateRecipe } from '@/services/recipes';
import type { Meal, MealPlan, MealSlot } from '@/domain/types';
import { Brand, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAppStore } from '@/store/AppContext';

const DISH_SUGGESTIONS = [
  'stir-fry',
  'pasta',
  'tacos',
  'omelette',
  'curry',
  'caesar salad',
];

type Tab = 'discover' | 'recipes' | 'planner';
const TABS: { key: Tab; label: string }[] = [
  { key: 'discover', label: 'Discover' },
  { key: 'recipes', label: 'My Recipes' },
  { key: 'planner', label: 'Planner' },
];

const SOURCE_LABEL: Record<NonNullable<Meal['source']>, string> = {
  catalog: 'Recipe book',
  generated: 'AI generated',
  imported: 'Imported',
  saved: 'Saved',
};

export default function MealsScreen() {
  const theme = useTheme();
  const {
    state,
    addListItems,
    saveRecipe,
    removeRecipe,
    planMeal,
    removePlannedMeal,
    cookMealNow,
  } = useAppStore();
  const params = useLocalSearchParams<{ dish?: string }>();

  const [tab, setTab] = useState<Tab>('discover');
  const [dish, setDish] = useState('');
  const [meal, setMeal] = useState<Meal | null>(null);
  const [servings, setServings] = useState(4);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generated, setGenerated] = useState<Meal[]>([]);
  const [recents, setRecents] = useState<Meal[]>([]);
  const [filter, setFilter] = useState<CookableFilter | null>(null);
  const [planPicker, setPlanPicker] = useState(false);
  const [confirmCook, setConfirmCook] = useState(false);
  const lastHandledDish = useRef<string | null>(null);
  const lastQuery = useRef('');

  useEffect(() => {
    cachedRecipes().then(setGenerated);
    recentRecipes().then(setRecents);
  }, []);

  const openMeal = (m: Meal, noticeText?: string | null) => {
    setMeal(m);
    setServings(m.servings);
    setConfirmCook(false);
    setPlanPicker(false);
    if (noticeText !== undefined) setNotice(noticeText);
    recordView(m).then(() => recentRecipes().then(setRecents));
  };

  /** Catalog first (offline); otherwise the AI generator. */
  const cook = async (name: string) => {
    const q = name.trim();
    if (!q) {
      setNotice('Type a dish first, or pick one of the suggestions below.');
      return;
    }
    setError(null);
    const catalogHit = resolveMeal(q);
    if (catalogHit && catalogHit.id !== 'meal-custom') {
      openMeal(catalogHit, null);
      return;
    }
    // Not in the catalog — generate with AI.
    if (!recognizer.simulated && !(await ensureAiConsent())) return;
    setGenerating(true);
    lastQuery.current = q;
    try {
      const recipe = await generateRecipe({
        request: q,
        dietary: state.dietary.tags,
        maxMinutes: state.dietary.maxMinutes,
      });
      setGenerated((g) => [recipe, ...g.filter((m) => m.id !== recipe.id)]);
      openMeal(recipe, null);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Could not generate that recipe.',
      );
    } finally {
      setGenerating(false);
    }
  };

  // Deep-link from Home's "Tonight's ideas" cards.
  useEffect(() => {
    if (params.dish && params.dish !== lastHandledDish.current) {
      lastHandledDish.current = params.dish;
      void cook(params.dish);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.dish]);

  const uploadRecipe = async () => {
    try {
      if (Platform.OS !== 'web') {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          alertDialog('Photo access needed', 'Allow photo library access in Settings.');
          return;
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.8,
      });
      if (result.canceled || result.assets.length === 0) return;

      if (!recognizer.simulated) {
        const consent = await ensureAiConsent();
        if (!consent) return;
      }
      setImporting(true);
      try {
        const scanned = await recognizer.detectRecipe([result.assets[0].uri]);
        const imported: Meal = { ...scanned.meal, source: 'imported', instructions: scanned.instructions };
        openMeal(imported);
        setServings(imported.servings);
        const inferred = scanned.inferredFields.length
          ? ` Inferred: ${scanned.inferredFields.join(', ')}.`
          : '';
        setNotice(
          `${recognizer.simulated ? 'Simulated import' : 'Recipe extracted'} — “${imported.name}”.${inferred}`,
        );
      } catch (err) {
        setNotice(err instanceof Error ? err.message : 'Could not read that recipe image.');
      } finally {
        setImporting(false);
      }
    } catch {
      alertDialog('Could not open photos');
    }
  };

  const scaled = useMemo(() => (meal ? scaleMeal(meal, servings) : null), [meal, servings]);
  const rows = useMemo(
    () => (scaled ? mealAvailability(scaled.ingredients, state.inventory) : []),
    [scaled, state.inventory],
  );
  const onListKeys = useMemo(
    () => ingredientKeysOnList(state.shoppingList),
    [state.shoppingList],
  );
  const missingRows = rows.filter((r) => r.status === 'missing' || r.status === 'partial');
  const toAddRows = missingRows.filter(
    (r) =>
      r.missing !== null &&
      r.missing > 0 &&
      !onListKeys.has(ingredientKey(r.ingredient.name)),
  );
  const isSaved = Boolean(
    meal && state.savedRecipes.some((m) => m.name.toLowerCase() === meal.name.toLowerCase()),
  );

  const cookablePool = useMemo(
    () => [...MEAL_CATALOG, ...generated, ...state.savedRecipes],
    [generated, state.savedRecipes],
  );
  const cookable = useMemo(
    () =>
      rankCookable(
        cookablePool.filter((m, i, a) => a.findIndex((x) => x.name === m.name) === i),
        state.inventory,
        state.dietary,
        filter ?? undefined,
      ).slice(0, 8),
    [cookablePool, state.inventory, state.dietary, filter],
  );

  const weekStart = weekStartMonday(new Date());
  const thisWeek = planForWeek(state.mealPlans, weekStart);
  const weekCount = thisWeek?.entries.length ?? 0;

  const addMissing = () => {
    if (!scaled) return;
    const drafts = toAddRows.map((r) =>
      toDraft(
        r.ingredient.name,
        r.ingredient.category,
        displayQty(r.missing!),
        r.ingredient.unit,
        'meal',
        `For ${scaled.name}`,
      ),
    );
    if (drafts.length === 0) {
      setNotice(
        missingRows.some((r) => r.missing !== null && r.missing > 0)
          ? 'All missing ingredients are already on your shopping list.'
          : 'Nothing concretely missing — check the "confirm" rows.',
      );
      return;
    }
    addListItems(drafts);
    setNotice(`Added ${drafts.length} item${drafts.length === 1 ? '' : 's'} to your shopping list.`);
  };

  return (
    <Screen
      header={
        <View style={styles.header}>
          <Text style={[styles.title, { color: theme.text }]}>Meals</Text>
          <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
            Pick a dish — we&apos;ll check your fridge.
          </Text>
          <View style={styles.segmentRow}>
            {TABS.map((t) => (
              <Pressable
                key={t.key}
                accessibilityRole="button"
                onPress={() => {
                  setTab(t.key);
                  setMeal(null);
                  setConfirmCook(false);
                  setPlanPicker(false);
                }}
                style={[styles.segment, tab === t.key && styles.segmentActive]}>
                <Text style={[styles.segmentText, tab === t.key && styles.segmentTextActive]}>
                  {t.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      }>
      {notice && (
        <Card style={styles.notice}>
          <Ionicons name="information-circle-outline" size={17} color={Brand.green700} />
          <Text style={[styles.noticeText, { color: theme.textSecondary }]}>{notice}</Text>
          <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setNotice(null)}>
            <Ionicons name="close" size={14} color={theme.textSecondary} />
          </Pressable>
        </Card>
      )}

      {scaled ? (
        confirmCook ? (
          <CookConfirm
            target={{ meal: scaled, servings }}
            inventory={state.inventory}
            onConfirm={(deductions) => {
              cookMealNow(scaled, servings, deductions);
              setConfirmCook(false);
              setNotice('Logged — inventory updated.');
            }}
            onCancel={() => setConfirmCook(false)}
          />
        ) : (
          <DetailCard
            meal={scaled}
            servings={servings}
            setServings={setServings}
            rows={rows}
            missingRows={missingRows}
            toAddRows={toAddRows}
            onListKeys={onListKeys}
            mealPlans={state.mealPlans}
            instructions={meal?.instructions ?? []}
            isSaved={isSaved}
            planPicker={planPicker}
            setPlanPicker={setPlanPicker}
            onBack={() => {
              setMeal(null);
              setDish('');
            }}
            onSave={() => {
              if (!meal) return;
              saveRecipe({
                name: meal.name,
                servings: meal.servings,
                prepMinutes: meal.prepMinutes,
                cookMinutes: meal.cookMinutes,
                description: meal.description,
                source: 'saved',
                ingredients: meal.ingredients,
                instructions: meal.instructions,
              });
              setNotice('Recipe saved.');
            }}
            onAddMissing={addMissing}
            onPlan={(planWeekStart, day, slot) => {
              if (!meal) return;
              planMeal(meal, planWeekStart, day, slot, servings);
              setNotice(`Planned for ${DAY_LABELS[day]} ${slot}.`);
            }}
            onRemovePlanned={(planWeekStart, entryId) => {
              removePlannedMeal(planWeekStart, entryId);
              setNotice('Removed from meal plan.');
            }}
            onOpenPlanner={() => router.push('/planner')}
            onCook={() => setConfirmCook(true)}
          />
        )
      ) : tab === 'discover' ? (
        <Discover
          theme={theme}
          dish={dish}
          setDish={setDish}
          onSearch={() => void cook(dish)}
          generating={generating}
          error={error}
          onRetry={() => void cook(lastQuery.current)}
          importing={importing}
          uploadRecipe={uploadRecipe}
          cookable={cookable}
          filter={filter}
          setFilter={setFilter}
          onCook={(name) => void cook(name)}
          onOpen={(m) => openMeal(m, null)}
        />
      ) : tab === 'recipes' ? (
        <MyRecipes
          theme={theme}
          saved={state.savedRecipes}
          generated={generated}
          recents={recents}
          onOpen={(m) => openMeal(m, null)}
          onRemove={removeRecipe}
        />
      ) : (
        <PlannerPreview theme={theme} weekCount={weekCount} />
      )}
    </Screen>
  );
}

// ── detail card ──────────────────────────────────────────────────────────

const AVAILABILITY_META: Record<Availability, { label: string; tone: 'green' | 'amber' | 'red' | 'neutral' }> = {
  have: { label: 'Have', tone: 'green' },
  partial: { label: 'Partial', tone: 'amber' },
  missing: { label: 'Missing', tone: 'red' },
  uncertain: { label: 'Confirm', tone: 'neutral' },
};

function DetailCard({
  meal,
  servings,
  setServings,
  rows,
  missingRows,
  toAddRows,
  onListKeys,
  mealPlans,
  instructions,
  isSaved,
  planPicker,
  setPlanPicker,
  onBack,
  onSave,
  onAddMissing,
  onPlan,
  onRemovePlanned,
  onOpenPlanner,
  onCook,
}: {
  meal: Meal;
  servings: number;
  setServings: (n: number) => void;
  rows: ReturnType<typeof mealAvailability>;
  missingRows: typeof rows;
  toAddRows: typeof rows;
  onListKeys: Set<string>;
  mealPlans: MealPlan[];
  instructions: string[];
  isSaved: boolean;
  planPicker: boolean;
  setPlanPicker: (v: boolean) => void;
  onBack: () => void;
  onSave: () => void;
  onAddMissing: () => void;
  onPlan: (weekStart: string, day: number, slot: MealSlot) => void;
  onRemovePlanned: (weekStart: string, entryId: string) => void;
  onOpenPlanner: () => void;
  onCook: () => void;
}) {
  const theme = useTheme();
  const total = mealTotalMinutes(meal);
  const concreteMissingCount = missingRows.filter(
    (r) => r.missing !== null && r.missing > 0,
  ).length;
  const allMissingOnList = concreteMissingCount > 0 && toAddRows.length === 0;
  const plannedCount = useMemo(() => {
    const key = meal.name.trim().toLowerCase();
    return mealPlans.reduce(
      (n, p) =>
        n + p.entries.filter((e) => e.meal.name.trim().toLowerCase() === key).length,
      0,
    );
  }, [meal.name, mealPlans]);

  return (
    <Card style={styles.planCard}>
      <MealHero id={meal.id} />
      <View style={styles.planBody}>
        <View style={styles.planHeader}>
          <View style={styles.planTitleBlock}>
            <Text style={[styles.planTitle, { color: theme.text }]}>{meal.name}</Text>
            <View style={styles.badgeRow}>
              {meal.source && <Badge label={SOURCE_LABEL[meal.source]} tone="neutral" />}
              <Badge
                label={
                  missingRows.length === 0
                    ? 'All in stock'
                    : `${rows.length - missingRows.length}/${rows.length} in stock`
                }
                tone={missingRows.length === 0 ? 'green' : 'amber'}
              />
              {plannedCount > 0 && (
                <Badge
                  label={plannedCount === 1 ? 'Planned' : `Planned (${plannedCount}×)`}
                  tone="green"
                />
              )}
            </View>
          </View>
          <View style={styles.servingsStepper}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Fewer servings"
              onPress={() => setServings(Math.max(1, servings - 1))}
              style={styles.stepBtn}>
              <Ionicons name="remove" size={16} color={Brand.green700} />
            </Pressable>
            <Text style={[styles.servingsText, { color: theme.text }]}>
              {servings} serving{servings === 1 ? '' : 's'}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="More servings"
              onPress={() => setServings(Math.min(12, servings + 1))}
              style={styles.stepBtn}>
              <Ionicons name="add" size={16} color={Brand.green700} />
            </Pressable>
          </View>
        </View>

        {meal.description ? (
          <Text style={[styles.description, { color: theme.textSecondary }]}>
            {meal.description}
          </Text>
        ) : null}
        <Text style={[styles.itemMeta, { color: theme.textSecondary }]}>
          {meal.prepMinutes > 0 ? `${meal.prepMinutes}m prep` : ''}
          {meal.cookMinutes ? ` · ${meal.cookMinutes}m cook` : ''}
          {total > 0 ? ` · ~${total}m total` : ''} · scaled for {servings}
        </Text>

        <View style={styles.ingredientsHeader}>
          <Text style={[styles.sectionHeaderTitle, { color: theme.text }]}>Ingredients</Text>
          <Text style={[styles.itemMeta, { color: theme.textSecondary }]}>
            {rows.length} item{rows.length === 1 ? '' : 's'}
          </Text>
        </View>

        {rows.map((r) => {
          const isOnList =
            (r.status === 'missing' || r.status === 'partial') &&
            onListKeys.has(ingredientKey(r.ingredient.name));
          const meta = isOnList
            ? { label: 'On list', tone: 'neutral' as const }
            : AVAILABILITY_META[r.status];
          return (
            <View key={r.ingredient.name} style={styles.ingredientRow}>
              <CategoryIcon category={r.ingredient.category} size={34} />
              <View style={styles.ingredientText}>
                <Text style={[styles.itemName, { color: theme.text }]}>
                  {r.ingredient.name}
                  {r.ingredient.optional ? ' (optional)' : ''}
                </Text>
                <Text style={[styles.itemMeta, { color: theme.textSecondary }]}>
                  Need {displayQty(r.ingredient.quantity)} {UNIT_LABELS[r.ingredient.unit]}
                  {r.have !== null ? ` · have ${displayQty(r.have)}` : ' · amount unconfirmed'}
                  {r.missing !== null && r.missing > 0 ? ` · missing ${displayQty(r.missing)}` : ''}
                </Text>
              </View>
              <Badge label={meta.label} tone={meta.tone} />
            </View>
          );
        })}

        {instructions.length > 0 && (
          <RecipeInstructions
            key={meal.id}
            steps={instructions}
            source={meal.source}
          />
        )}

        {planPicker && (
          <PlanPicker
            meal={meal}
            servings={servings}
            mealPlans={mealPlans}
            onPlan={onPlan}
            onRemove={onRemovePlanned}
            onOpenPlanner={onOpenPlanner}
            onClose={() => setPlanPicker(false)}
          />
        )}

        <View style={styles.planActions}>
          <Button title="Change dish" variant="ghost" compact onPress={onBack} />
          <Button
            title={isSaved ? 'Saved' : 'Save'}
            variant="outline"
            compact
            icon={isSaved ? 'bookmark' : 'bookmark-outline'}
            disabled={isSaved}
            onPress={onSave}
          />
          <Button
            title={planPicker ? 'Hide plan' : 'Add to plan'}
            variant="outline"
            compact
            icon="calendar-outline"
            onPress={() => setPlanPicker(!planPicker)}
          />
          <Button
            title={
              allMissingOnList
                ? 'All missing on list'
                : `Add ${toAddRows.length} missing to list`
            }
            compact
            icon={allMissingOnList ? 'checkmark-circle-outline' : 'cart-outline'}
            disabled={toAddRows.length === 0}
            onPress={onAddMissing}
          />
          <Button
            title="Mark as cooked"
            variant="outline"
            compact
            icon="checkmark-done-outline"
            onPress={onCook}
          />
        </View>
      </View>
    </Card>
  );
}

// ── discover tab ─────────────────────────────────────────────────────────

function Discover({
  theme,
  dish,
  setDish,
  onSearch,
  generating,
  error,
  onRetry,
  importing,
  uploadRecipe,
  cookable,
  filter,
  setFilter,
  onCook,
  onOpen,
}: {
  theme: ReturnType<typeof useTheme>;
  dish: string;
  setDish: (s: string) => void;
  onSearch: () => void;
  generating: boolean;
  error: string | null;
  onRetry: () => void;
  importing: boolean;
  uploadRecipe: () => void;
  cookable: { meal: Meal; coverage: number; missingCount: number; usesExpiring: boolean }[];
  filter: CookableFilter | null;
  setFilter: (f: CookableFilter | null) => void;
  onCook: (name: string) => void;
  onOpen: (m: Meal) => void;
}) {
  return (
    <>
      <View style={[styles.searchRow, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Ionicons name="search" size={17} color={theme.textSecondary} />
        <TextInput
          value={dish}
          onChangeText={setDish}
          placeholder="What are you craving?"
          placeholderTextColor={theme.textSecondary}
          returnKeyType="search"
          onSubmitEditing={onSearch}
          style={[styles.searchInput, { color: theme.text }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Find recipe"
          onPress={onSearch}
          disabled={generating}
          style={styles.searchGo}>
          {generating ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Ionicons name="arrow-forward" size={16} color="#FFFFFF" />
          )}
        </Pressable>
      </View>

      {generating && (
        <Card style={styles.notice}>
          <ActivityIndicator size="small" color={Brand.green700} />
          <Text style={[styles.noticeText, { color: theme.textSecondary }]}>
            Writing a recipe for you…
          </Text>
        </Card>
      )}
      {error && (
        <Card style={styles.notice}>
          <Ionicons name="alert-circle-outline" size={17} color={Brand.red} />
          <Text style={[styles.noticeText, { color: theme.textSecondary }]}>{error}</Text>
          <Button title="Retry" variant="outline" compact onPress={onRetry} />
        </Card>
      )}

      <Card style={styles.empty}>
        <Text style={[styles.cardTitle, { color: theme.text }]}>Cook with what you have</Text>
        <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
          Search any dish — the recipe book covers the classics, and AI writes
          the rest. Or import a recipe screenshot.
        </Text>
        <Button
          title={importing ? 'Extracting recipe…' : 'Upload recipe screenshot'}
          variant="outline"
          icon="image-outline"
          disabled={importing}
          onPress={uploadRecipe}
        />
        <View style={styles.chips}>
          {DISH_SUGGESTIONS.map((s) => (
            <Pressable
              key={s}
              accessibilityRole="button"
              onPress={() => onCook(s)}
              style={styles.chip}>
              <Text style={styles.chipText}>{s}</Text>
            </Pressable>
          ))}
        </View>
      </Card>

      <View style={styles.chips}>
        {(Object.keys(FILTER_LABELS) as CookableFilter[]).map((f) => (
          <Pressable
            key={f}
            accessibilityRole="button"
            onPress={() => setFilter(filter === f ? null : f)}
            style={[styles.chip, filter === f && styles.chipActive]}>
            <Text style={[styles.chipText, filter === f && styles.chipTextActive]}>
              {FILTER_LABELS[f]}
            </Text>
          </Pressable>
        ))}
      </View>

      {cookable.length > 0 && (
        <>
          <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>
            FROM YOUR FRIDGE
          </Text>
          <FlatList
            data={cookable}
            keyExtractor={(s) => s.meal.id}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.mealRow}
            renderItem={({ item }) => (
              <RecipeCard
                meal={item.meal}
                coverage={item.coverage}
                usesExpiring={item.usesExpiring}
                onPress={() => onOpen(item.meal)}
              />
            )}
          />
        </>
      )}
    </>
  );
}

// ── my recipes tab ───────────────────────────────────────────────────────

function MyRecipes({
  theme,
  saved,
  generated,
  recents,
  onOpen,
  onRemove,
}: {
  theme: ReturnType<typeof useTheme>;
  saved: Meal[];
  generated: Meal[];
  recents: Meal[];
  onOpen: (m: Meal) => void;
  onRemove: (id: string) => void;
}) {
  if (saved.length === 0 && generated.length === 0 && recents.length === 0) {
    return (
      <Card>
        <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
          No recipes yet — generate one in Discover or import a screenshot.
        </Text>
      </Card>
    );
  }
  const savedNames = new Set(saved.map((m) => m.name));
  const recentOnly = recents.filter(
    (m) => !savedNames.has(m.name) && !generated.some((g) => g.name === m.name),
  );
  return (
    <>
      {recentOnly.length > 0 && (
        <>
          <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>
            RECENTLY VIEWED
          </Text>
          <Card style={styles.group}>
            {recentOnly.slice(0, 5).map((m, i) => (
              <RecipeRow key={m.id} meal={m} index={i} onOpen={onOpen} />
            ))}
          </Card>
        </>
      )}
      {generated.length > 0 && (
        <>
          <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>
            AI GENERATED
          </Text>
          <Card style={styles.group}>
            {generated.map((m, i) => (
              <RecipeRow key={m.id} meal={m} index={i} onOpen={onOpen} />
            ))}
          </Card>
        </>
      )}
      {saved.length > 0 && (
        <>
          <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>
            SAVED
          </Text>
          <Card style={styles.group}>
            {saved.map((m, i) => (
              <RecipeRow key={m.id} meal={m} index={i} onOpen={onOpen} onRemove={onRemove} />
            ))}
          </Card>
        </>
      )}
    </>
  );
}

function RecipeRow({
  meal,
  index,
  onOpen,
  onRemove,
}: {
  meal: Meal;
  index: number;
  onOpen: (m: Meal) => void;
  onRemove?: (id: string) => void;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.savedRow,
        index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
      ]}>
      <Pressable accessibilityRole="button" style={styles.savedBody} onPress={() => onOpen(meal)}>
        <View style={styles.savedTitleRow}>
          <Text style={[styles.itemName, { color: theme.text }]}>{meal.name}</Text>
          {meal.source === 'generated' && <Badge label="AI" tone="green" />}
        </View>
        <Text style={[styles.itemMeta, { color: theme.textSecondary }]}>
          {meal.ingredients.length} ingredients · {meal.servings} servings
          {mealTotalMinutes(meal) > 0 ? ` · ~${mealTotalMinutes(meal)}m` : ''}
        </Text>
      </Pressable>
      {onRemove && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${meal.name}`}
          hitSlop={8}
          onPress={() => onRemove(meal.id)}>
          <Ionicons name="close" size={18} color={theme.textSecondary} />
        </Pressable>
      )}
    </View>
  );
}

// ── planner tab ──────────────────────────────────────────────────────────

function PlannerPreview({
  theme,
  weekCount,
}: {
  theme: ReturnType<typeof useTheme>;
  weekCount: number;
}) {
  return (
    <Card style={styles.empty}>
      <Ionicons name="calendar-outline" size={28} color={Brand.green700} />
      <Text style={[styles.cardTitle, { color: theme.text }]}>This week&apos;s plan</Text>
      <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
        {weekCount === 0
          ? 'Nothing planned yet — pick meals and we\'ll build a shopping list that shares ingredients across the week.'
          : `${weekCount} meal${weekCount === 1 ? '' : 's'} planned this week.`}
      </Text>
      <Button
        title="Open weekly planner"
        icon="calendar-outline"
        onPress={() => router.push('/planner')}
      />
    </Card>
  );
}

// ── shared bits ──────────────────────────────────────────────────────────

function MealHero({ id }: { id: string }) {
  const uri = mealImage(id);
  const [failed, setFailed] = useState(false);
  return (
    <View style={styles.hero}>
      {uri && !failed ? (
        <Image
          source={{ uri }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <View style={styles.heroFallback}>
          <View style={styles.heroFallbackIcon}>
            <Ionicons name="restaurant" size={30} color={Brand.green100} />
          </View>
        </View>
      )}
    </View>
  );
}

function RecipeCard({
  meal,
  coverage,
  usesExpiring,
  onPress,
}: {
  meal: Meal;
  coverage: number;
  usesExpiring: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const [failed, setFailed] = useState(false);
  const uri = failed ? undefined : mealImage(meal.id);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.recipeCard, { backgroundColor: theme.card }]}>
      <View style={[styles.recipeImage, { backgroundColor: Brand.green100 }]}>
        {uri ? (
          <Image
            source={{ uri }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            onError={() => setFailed(true)}
          />
        ) : (
          <Ionicons name="restaurant" size={24} color={Brand.green700} />
        )}
      </View>
      <View style={styles.recipeBody}>
        <Text style={[styles.recipeName, { color: theme.text }]} numberOfLines={2}>
          {meal.name}
        </Text>
        <View style={styles.coverageBar}>
          <View style={[styles.coverageFill, { width: `${Math.round(coverage * 100)}%` }]} />
        </View>
        <Text style={[styles.itemMeta, { color: theme.textSecondary }]}>
          {Math.round(coverage * 100)}% in stock · ~{mealTotalMinutes(meal)}m
        </Text>
        {usesExpiring && (
          <Text style={styles.expiringTag}>uses expiring items</Text>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
    gap: 2,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  subtitle: {
    fontSize: 14,
  },
  segmentRow: {
    flexDirection: 'row',
    gap: 4,
    backgroundColor: Brand.green100,
    borderRadius: Radius.pill,
    padding: 3,
    marginTop: Spacing.two,
    alignSelf: 'flex-start',
  },
  segment: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: Radius.pill,
  },
  segmentActive: { backgroundColor: Brand.green900 },
  segmentText: { fontSize: 13, fontWeight: '600', color: Brand.green700 },
  segmentTextActive: { color: '#FFFFFF' },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingLeft: Spacing.three,
    paddingRight: 6,
    paddingVertical: 6,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    paddingVertical: 8,
  },
  searchGo: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Brand.green900,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two + 2,
  },
  noticeText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '500',
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  empty: {
    gap: Spacing.two,
    alignItems: 'flex-start',
  },
  emptyText: {
    fontSize: 14,
    lineHeight: 20,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  chip: {
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: '#D8DFD8',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipActive: { backgroundColor: Brand.green900, borderColor: Brand.green900 },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: Brand.green700,
  },
  chipTextActive: { color: '#FFFFFF' },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    paddingHorizontal: Spacing.one,
    marginTop: Spacing.two,
    marginBottom: Spacing.two,
  },
  group: { padding: 0, overflow: 'hidden' },
  mealRow: {
    gap: Spacing.three,
    paddingRight: Spacing.three,
  },
  recipeCard: {
    width: 168,
    borderRadius: Radius.lg,
    overflow: 'hidden',
  },
  recipeImage: {
    width: '100%',
    height: 104,
    overflow: 'hidden',
  },
  recipeBody: {
    padding: Spacing.two + 4,
    gap: 6,
  },
  recipeName: {
    fontSize: 14.5,
    fontWeight: '700',
    lineHeight: 19,
  },
  coverageBar: {
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E4EAE2',
    overflow: 'hidden',
  },
  coverageFill: {
    height: '100%',
    backgroundColor: Brand.green500,
    borderRadius: 2,
  },
  expiringTag: { fontSize: 11, fontWeight: '700', color: Brand.amber },
  itemName: {
    fontSize: 15,
    fontWeight: '600',
  },
  itemMeta: {
    fontSize: 13,
  },
  planCard: {
    padding: 0,
    overflow: 'hidden',
  },
  hero: {
    height: 180,
    backgroundColor: Brand.green100,
  },
  heroFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.green900,
  },
  heroFallbackIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  planBody: {
    padding: Spacing.three,
    gap: Spacing.two,
  },
  planHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  planTitleBlock: {
    gap: 6,
    flexShrink: 1,
  },
  badgeRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  planTitle: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  description: { fontSize: 14, lineHeight: 20 },
  servingsStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  stepBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: Brand.green100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  servingsText: {
    fontSize: 13,
    fontWeight: '700',
    minWidth: 68,
    textAlign: 'center',
  },
  ingredientsHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: Spacing.one,
  },
  sectionHeaderTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  ingredientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.one,
  },
  ingredientText: {
    flex: 1,
    gap: 2,
  },
  planActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  savedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
  },
  savedBody: {
    flex: 1,
    gap: 2,
  },
  savedTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
