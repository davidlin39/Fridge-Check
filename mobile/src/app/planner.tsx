/**
 * Weekly meal planner — Mon–Sun × breakfast/lunch/dinner/snack grid.
 *
 * Entries come from recipe detail "Add to plan". Each entry supports
 * servings adjustment, cooked marking (with deduction confirmation), and
 * removal. "Generate shopping list" consolidates requirements across the
 * whole plan minus inventory, merged with personalized restocks —
 * idempotent, manual items preserved.
 */

import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CookConfirm } from '@/components/cook-confirm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Brand, Radius, Spacing } from '@/constants/theme';
import {
  DAY_LABELS,
  MEAL_SLOTS,
  dayDate,
  mealTotalMinutes,
  planForWeek,
  shiftWeek,
  weekStartMonday,
} from '@/domain/planner';
import type { MealPlanEntry, MealSlot } from '@/domain/types';
import { useTheme } from '@/hooks/use-theme';
import { useAppStore } from '@/store/AppContext';

const SLOT_LABEL: Record<MealSlot, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snack',
};

const DIETARY_TAGS = [
  'vegetarian',
  'vegan',
  'gluten-free',
  'dairy-free',
  'nut-free',
  'high-protein',
  'low-carb',
];

const TIME_OPTIONS: (number | undefined)[] = [undefined, 30, 45, 60];

export default function PlannerScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const {
    state,
    removePlannedMeal,
    setPlannedServings,
    markCooked,
    generateShoppingList,
    setDietaryPrefs,
  } = useAppStore();

  const [weekStart, setWeekStart] = useState(() => weekStartMonday(new Date()));
  const [confirmEntry, setConfirmEntry] = useState<MealPlanEntry | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showPrefs, setShowPrefs] = useState(false);

  const plan = planForWeek(state.mealPlans, weekStart);
  const entries = plan?.entries ?? [];
  const isThisWeek = weekStart === weekStartMonday(new Date());
  const weekLabel = useMemo(() => {
    const fmt = (iso: string) =>
      new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      });
    return `${fmt(weekStart)} – ${fmt(dayDate(weekStart, 6))}`;
  }, [weekStart]);

  const genList = () => {
    const n = generateShoppingList(weekStart);
    setNotice(
      n === 0
        ? 'Nothing to add — you\'re stocked for the week.'
        : `Added ${n} item${n === 1 ? '' : 's'} to your shopping list.`,
    );
    if (n > 0) router.push('/(tabs)/list');
  };

  const toggleTag = (tag: string) =>
    setDietaryPrefs({
      ...state.dietary,
      tags: state.dietary.tags.includes(tag)
        ? state.dietary.tags.filter((t) => t !== tag)
        : [...state.dietary.tags, tag],
    });

  return (
    <View
      style={[
        styles.root,
        { backgroundColor: theme.background, paddingTop: insets.top + Spacing.two },
      ]}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          style={[styles.navBtn, { backgroundColor: theme.backgroundElement }]}
          hitSlop={8}>
          <Ionicons name="chevron-down" size={20} color={theme.text} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: theme.text }]}>Weekly Planner</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dietary preferences"
          onPress={() => setShowPrefs((v) => !v)}
          style={[styles.navBtn, { backgroundColor: theme.backgroundElement }]}
          hitSlop={8}>
          <Ionicons name="options-outline" size={18} color={theme.text} />
        </Pressable>
      </View>

      <View style={styles.weekNav}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous week"
          onPress={() => setWeekStart((w) => shiftWeek(w, -1))}
          hitSlop={10}>
          <Ionicons name="chevron-back" size={20} color={Brand.green700} />
        </Pressable>
        <View style={styles.weekLabel}>
          <Text style={[styles.weekText, { color: theme.text }]}>{weekLabel}</Text>
          {isThisWeek && <Badge label="This week" tone="green" />}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next week"
          onPress={() => setWeekStart((w) => shiftWeek(w, 1))}
          hitSlop={10}>
          <Ionicons name="chevron-forward" size={20} color={Brand.green700} />
        </Pressable>
      </View>

      {showPrefs && (
        <Card>
          <Text style={[styles.prefsTitle, { color: theme.text }]}>Dietary preferences</Text>
          <View style={styles.chips}>
            {DIETARY_TAGS.map((t) => {
              const active = state.dietary.tags.includes(t);
              return (
                <Pressable
                  key={t}
                  accessibilityRole="button"
                  onPress={() => toggleTag(t)}
                  style={[styles.chip, active && styles.chipActive]}>
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{t}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.chips}>
            <Text style={[styles.prefLabel, { color: theme.textSecondary }]}>Max time:</Text>
            {TIME_OPTIONS.map((m) => {
              const active = state.dietary.maxMinutes === m;
              return (
                <Pressable
                  key={m ?? 'any'}
                  accessibilityRole="button"
                  onPress={() => setDietaryPrefs({ ...state.dietary, maxMinutes: m })}
                  style={[styles.chip, active && styles.chipActive]}>
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {m ? `≤${m}m` : 'Any'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Card>
      )}

      {notice && (
        <Card style={styles.noticeCard}>
          <Text style={[styles.noticeText, { color: theme.textSecondary }]}>{notice}</Text>
          <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setNotice(null)}>
            <Ionicons name="close" size={14} color={theme.textSecondary} />
          </Pressable>
        </Card>
      )}

      {confirmEntry && (
        <View style={styles.confirmWrap}>
          <CookConfirm
            target={{
              id: confirmEntry.id,
              meal: confirmEntry.meal,
              servings: confirmEntry.servings,
            }}
            inventory={state.inventory}
            onConfirm={(deductions) => {
              markCooked(weekStart, confirmEntry.id, deductions);
              setConfirmEntry(null);
            }}
            onCancel={() => setConfirmEntry(null)}
          />
        </View>
      )}

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {DAY_LABELS.map((label, day) => {
          const dayEntries = MEAL_SLOTS.map((slot) =>
            entries.find((e) => e.day === day && e.slot === slot),
          );
          const hasAny = dayEntries.some(Boolean);
          return (
            <View key={label} style={styles.dayBlock}>
              <View style={styles.dayHeader}>
                <Text style={[styles.dayLabel, { color: theme.text }]}>{label}</Text>
                <Text style={[styles.dayDate, { color: theme.textSecondary }]}>
                  {new Date(`${dayDate(weekStart, day)}T00:00:00Z`).toLocaleDateString(undefined, {
                    month: 'numeric',
                    day: 'numeric',
                    timeZone: 'UTC',
                  })}
                </Text>
              </View>
              {!hasAny ? (
                <Text style={[styles.emptyDay, { color: theme.textSecondary }]}>
                  — add meals from a recipe&apos;s &quot;Add to plan&quot;
                </Text>
              ) : (
                dayEntries.map(
                  (entry, i) =>
                    entry && (
                      <Card key={entry.id} style={styles.entryCard}>
                        <View style={styles.entryTop}>
                          <View style={styles.entryText}>
                            <Text style={[styles.slotLabel, { color: theme.textSecondary }]}>
                              {SLOT_LABEL[MEAL_SLOTS[i]]}
                            </Text>
                            <Text style={[styles.entryName, { color: theme.text }]}>
                              {entry.meal.name}
                            </Text>
                            <Text style={[styles.entryMeta, { color: theme.textSecondary }]}>
                              {mealTotalMinutes(entry.meal) > 0
                                ? `~${mealTotalMinutes(entry.meal)}m · `
                                : ''}
                              {entry.meal.ingredients.length} ingredients
                            </Text>
                          </View>
                          {entry.cookedAt ? (
                            <Badge label="Cooked" tone="green" />
                          ) : (
                            <View style={styles.entryActions}>
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={`Mark ${entry.meal.name} cooked`}
                                style={styles.miniBtn}
                                onPress={() => setConfirmEntry(entry)}>
                                <Ionicons name="checkmark" size={15} color={Brand.green700} />
                              </Pressable>
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={`Remove ${entry.meal.name}`}
                                style={styles.miniBtn}
                                onPress={() => removePlannedMeal(weekStart, entry.id)}>
                                <Ionicons name="close" size={15} color={Brand.red} />
                              </Pressable>
                            </View>
                          )}
                        </View>
                        {!entry.cookedAt && (
                          <View style={styles.servRow}>
                            <Text style={[styles.entryMeta, { color: theme.textSecondary }]}>
                              Servings
                            </Text>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel="Fewer servings"
                              style={styles.stepBtn}
                              onPress={() =>
                                setPlannedServings(weekStart, entry.id, entry.servings - 1)
                              }>
                              <Ionicons name="remove" size={13} color={Brand.green700} />
                            </Pressable>
                            <Text style={[styles.servVal, { color: theme.text }]}>
                              {entry.servings}
                            </Text>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel="More servings"
                              style={styles.stepBtn}
                              onPress={() =>
                                setPlannedServings(weekStart, entry.id, entry.servings + 1)
                              }>
                              <Ionicons name="add" size={13} color={Brand.green700} />
                            </Pressable>
                          </View>
                        )}
                      </Card>
                    ),
                )
              )}
            </View>
          );
        })}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + Spacing.two }]}>
        <Button
          title="Generate shopping list"
          icon="cart-outline"
          onPress={genList}
          disabled={entries.filter((e) => !e.cookedAt).length === 0}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
  },
  navBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 17, fontWeight: '700' },
  weekNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
  },
  weekLabel: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  weekText: { fontSize: 15, fontWeight: '700' },
  prefsTitle: { fontSize: 14, fontWeight: '700', marginBottom: Spacing.two },
  prefLabel: { fontSize: 13, fontWeight: '600', alignSelf: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: {
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: '#D8DFD8',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipActive: { backgroundColor: Brand.green900, borderColor: Brand.green900 },
  chipText: { fontSize: 12.5, fontWeight: '600', color: Brand.green700 },
  chipTextActive: { color: '#FFFFFF' },
  noticeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  noticeText: { flex: 1, fontSize: 13.5, fontWeight: '500' },
  confirmWrap: { paddingHorizontal: Spacing.three, marginBottom: Spacing.two },
  content: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.four },
  dayBlock: { marginBottom: Spacing.three },
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    marginBottom: Spacing.one,
  },
  dayLabel: { fontSize: 15, fontWeight: '800' },
  dayDate: { fontSize: 12 },
  emptyDay: { fontSize: 12.5, fontStyle: 'italic', paddingLeft: 2 },
  entryCard: { padding: Spacing.two + 4, marginBottom: Spacing.one },
  entryTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  entryText: { flex: 1, gap: 1 },
  slotLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' },
  entryName: { fontSize: 15, fontWeight: '700' },
  entryMeta: { fontSize: 12.5 },
  entryActions: { flexDirection: 'row', gap: 6 },
  miniBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: Brand.green100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  servRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: Spacing.two,
  },
  stepBtn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: Brand.green100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  servVal: { fontSize: 13, fontWeight: '700', minWidth: 16, textAlign: 'center' },
  footer: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E0E7DE',
  },
});
