import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { CategoryIcon } from '@/components/category-icon';
import { Screen } from '@/components/screen';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { mealImage } from '@/data/food-images';
import { UNIT_LABELS } from '@/domain/categories';
import {
  compareMealToInventory,
  missingCount,
  resolveMeal,
  scaleMeal,
  suggestMeals,
} from '@/domain/meals';
import { toDraft } from '@/domain/shoppingList';
import { ensureAiConsent } from '@/lib/consent';
import { recognizer } from '@/services/recognition';
import type { Meal } from '@/domain/types';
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

export default function MealsScreen() {
  const theme = useTheme();
  const { state, addListItems, saveRecipe, removeRecipe } = useAppStore();
  const params = useLocalSearchParams<{ dish?: string }>();

  const [dish, setDish] = useState('');
  const [meal, setMeal] = useState<Meal | null>(null);
  const [servings, setServings] = useState(4);
  const [instructions, setInstructions] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const lastHandledDish = useRef<string | null>(null);

  const cook = (name: string) => {
    const found = resolveMeal(name);
    if (!found) {
      setNotice('Type a dish first, or pick one of the suggestions below.');
      return;
    }
    setNotice(null);
    setMeal(found);
    setServings(found.servings);
    setInstructions([]);
  };

  // Deep-link from Home's "Tonight's ideas" cards.
  useEffect(() => {
    if (params.dish && params.dish !== lastHandledDish.current) {
      lastHandledDish.current = params.dish;
      cook(params.dish);
    }
  }, [params.dish]);

  const uploadRecipe = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Photo access needed', 'Allow photo library access in Settings.');
        return;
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
        setMeal(scanned.meal);
        setServings(scanned.meal.servings);
        setInstructions(scanned.instructions);
        const inferred = scanned.inferredFields.length
          ? ` Inferred: ${scanned.inferredFields.join(', ')}.`
          : '';
        setNotice(
          `${recognizer.simulated ? 'Simulated import' : 'Recipe extracted'} — “${scanned.meal.name}”.${inferred}`,
        );
      } catch (err) {
        setNotice(err instanceof Error ? err.message : 'Could not read that recipe image.');
      } finally {
        setImporting(false);
      }
    } catch {
      Alert.alert('Could not open photos');
    }
  };

  const scaled = useMemo(
    () => (meal ? scaleMeal(meal, servings) : null),
    [meal, servings],
  );
  const rows = useMemo(
    () => (scaled ? compareMealToInventory(scaled, state.inventory) : []),
    [scaled, state.inventory],
  );
  const missing = missingCount(rows);
  const covered = rows.length - missing;
  const suggestions = useMemo(() => suggestMeals(state.inventory, 4), [state.inventory]);
  const isSaved = Boolean(
    meal && state.savedRecipes.some((m) => m.name.toLowerCase() === meal.name.toLowerCase()),
  );

  const addMissing = () => {
    if (!scaled) return;
    const drafts = rows
      .filter((r) => !r.covered)
      .map((r) =>
        toDraft(
          r.ingredient.name,
          r.ingredient.category,
          r.missing,
          r.ingredient.unit,
          'meal',
          `For ${scaled.name}`,
        ),
      );
    if (drafts.length === 0) {
      setNotice('You already have everything for this dish.');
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
        </View>
      }>
      <View
        style={[
          styles.searchRow,
          { backgroundColor: theme.card, borderColor: theme.border },
        ]}>
        <Ionicons name="search" size={17} color={theme.textSecondary} />
        <TextInput
          value={dish}
          onChangeText={setDish}
          placeholder="What do you want to cook?"
          placeholderTextColor={theme.textSecondary}
          returnKeyType="search"
          onSubmitEditing={() => cook(dish)}
          style={[styles.searchInput, { color: theme.text }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Look up dish"
          onPress={() => cook(dish)}
          style={styles.searchGo}>
          <Ionicons name="arrow-forward" size={16} color="#FFFFFF" />
        </Pressable>
      </View>

      {notice && (
        <Card style={styles.notice}>
          <Ionicons name="information-circle-outline" size={17} color={Brand.green700} />
          <Text style={[styles.noticeText, { color: theme.textSecondary }]}>{notice}</Text>
        </Card>
      )}

      {scaled === null ? (
        <>
          <Card style={styles.empty}>
            <Text style={[styles.cardTitle, { color: theme.text }]}>Dinner, planned</Text>
            <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
              Search for a dish or import a recipe screenshot — we&apos;ll compare its
              ingredients against what&apos;s in stock.
            </Text>
            <Button
              title={importing ? 'Extracting recipe…' : 'Upload recipe screenshot'}
              variant="outline"
              icon="image-outline"
              disabled={importing}
              onPress={uploadRecipe}
            />
            {importing && <ActivityIndicator color={Brand.green700} />}
            <View style={styles.chips}>
              {DISH_SUGGESTIONS.map((s) => (
                <Pressable
                  key={s}
                  accessibilityRole="button"
                  onPress={() => cook(s)}
                  style={styles.chip}>
                  <Text style={styles.chipText}>{s}</Text>
                </Pressable>
              ))}
            </View>
          </Card>

          <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>
            RECIPES YOU CAN MOSTLY MAKE
          </Text>
          <FlatList
            data={suggestions}
            keyExtractor={(s) => s.meal.id}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.mealRow}
            renderItem={({ item }) => (
              <RecipeCard meal={item.meal} coverage={item.coverage} onPress={() => cook(item.meal.name)} />
            )}
          />

          {state.savedRecipes.length > 0 && (
            <>
              <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>
                SAVED RECIPES
              </Text>
              <Card>
                {state.savedRecipes.map((m, i) => (
                  <View
                    key={m.id}
                    style={[
                      styles.savedRow,
                      i > 0 && {
                        borderTopWidth: StyleSheet.hairlineWidth,
                        borderTopColor: theme.border,
                      },
                    ]}>
                    <Pressable
                      accessibilityRole="button"
                      style={styles.savedBody}
                      onPress={() => cook(m.name)}>
                      <Text style={[styles.itemName, { color: theme.text }]}>{m.name}</Text>
                      <Text style={[styles.itemMeta, { color: theme.textSecondary }]}>
                        {m.ingredients.length} ingredients · {m.servings} servings
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${m.name}`}
                      hitSlop={8}
                      onPress={() => removeRecipe(m.id)}>
                      <Ionicons name="close" size={18} color={theme.textSecondary} />
                    </Pressable>
                  </View>
                ))}
              </Card>
            </>
          )}
        </>
      ) : (
        <Card style={styles.planCard}>
          <MealHero id={scaled.id} />
          <View style={styles.planBody}>
            <View style={styles.planHeader}>
              <View style={styles.planTitleBlock}>
                <Text style={[styles.planTitle, { color: theme.text }]}>{scaled.name}</Text>
                <Badge
                  label={missing === 0 ? 'All in stock' : `${covered}/${rows.length} in stock`}
                  tone={missing === 0 ? 'green' : 'amber'}
                />
              </View>
              <View style={styles.servingsStepper}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Fewer servings"
                  onPress={() => setServings((s) => Math.max(1, s - 1))}
                  style={styles.stepBtn}>
                  <Ionicons name="remove" size={16} color={Brand.green700} />
                </Pressable>
                <Text style={[styles.servingsText, { color: theme.text }]}>
                  {servings} serving{servings === 1 ? '' : 's'}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="More servings"
                  onPress={() => setServings((s) => Math.min(12, s + 1))}
                  style={styles.stepBtn}>
                  <Ionicons name="add" size={16} color={Brand.green700} />
                </Pressable>
              </View>
            </View>

            <Text style={[styles.itemMeta, { color: theme.textSecondary }]}>
              {scaled.prepMinutes > 0 ? `~${scaled.prepMinutes} min · ` : ''}ingredients
              scaled for {servings}
            </Text>

            {instructions.length > 0 && (
              <View style={styles.instructions}>
                <Text style={[styles.instructionsTitle, { color: theme.text }]}>
                  Instructions
                </Text>
                {instructions.map((step, i) => (
                  <Text
                    key={i}
                    style={[styles.instructionStep, { color: theme.textSecondary }]}>
                    {i + 1}. {step}
                  </Text>
                ))}
              </View>
            )}

            {rows.map((r) => (
              <View key={r.ingredient.name} style={styles.ingredientRow}>
                <CategoryIcon category={r.ingredient.category} size={34} />
                <View style={styles.ingredientText}>
                  <Text style={[styles.itemName, { color: theme.text }]}>
                    {r.ingredient.name}
                  </Text>
                  <Text style={[styles.itemMeta, { color: theme.textSecondary }]}>
                    Need {r.ingredient.quantity} {UNIT_LABELS[r.ingredient.unit]} · have{' '}
                    {r.have}
                  </Text>
                </View>
                {r.covered ? (
                  <Badge label="Have" tone="green" />
                ) : r.have > 0 ? (
                  <Badge label={`+${r.missing} more`} tone="amber" />
                ) : (
                  <Badge label="Missing" tone="red" />
                )}
              </View>
            ))}

            <View style={styles.planActions}>
              <Button
                title="Change dish"
                variant="ghost"
                compact
                onPress={() => {
                  setMeal(null);
                  setDish('');
                }}
              />
              <Button
                title={isSaved ? 'Saved' : 'Save'}
                variant="outline"
                compact
                icon={isSaved ? 'bookmark' : 'bookmark-outline'}
                disabled={isSaved}
                onPress={() => {
                  if (!meal) return;
                  saveRecipe({
                    name: meal.name,
                    servings: meal.servings,
                    prepMinutes: meal.prepMinutes,
                    ingredients: meal.ingredients,
                    instructions,
                  });
                }}
              />
              <Button
                title={`Add ${missing} missing to list`}
                compact
                icon="cart-outline"
                disabled={missing === 0}
                onPress={addMissing}
              />
            </View>
          </View>
        </Card>
      )}
    </Screen>
  );
}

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
          <Ionicons name="restaurant" size={34} color={Brand.green300} />
        </View>
      )}
    </View>
  );
}

function RecipeCard({
  meal,
  coverage,
  onPress,
}: {
  meal: Meal;
  coverage: number;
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
          {Math.round(coverage * 100)}% in stock · ~{meal.prepMinutes}m
        </Text>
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
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: Brand.green700,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    paddingHorizontal: Spacing.one,
    marginBottom: Spacing.two,
  },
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
    backgroundColor: '#0E1713',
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
  planTitle: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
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
  instructions: {
    gap: 4,
    backgroundColor: '#EFF5EE',
    borderRadius: Radius.sm,
    padding: Spacing.two + 4,
  },
  instructionsTitle: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 2,
  },
  instructionStep: {
    fontSize: 13,
    lineHeight: 18,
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
    paddingVertical: Spacing.two,
  },
  savedBody: {
    flex: 1,
    gap: 2,
  },
});
