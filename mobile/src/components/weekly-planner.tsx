import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { CookConfirm } from '@/components/cook-confirm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Brand, Radius, Spacing } from '@/constants/theme';
import { mealImage } from '@/data/food-images';
import { MEAL_CATALOG } from '@/domain/meals';
import {
  DAY_LABELS,
  dayDate,
  mealTotalMinutes,
  planForWeek,
  shiftWeek,
  weekStartMonday,
} from '@/domain/planner';
import type { Meal, MealPlanEntry, MealSlot } from '@/domain/types';
import { useTheme } from '@/hooks/use-theme';
import { useAppStore } from '@/store/AppContext';

type PlannerView = 'day' | 'week';

interface SlotMeta {
  slot: MealSlot;
  label: string;
  time: string;
  shortTime: string;
  icon: keyof typeof Ionicons.glyphMap;
  tint: string;
  accent: string;
}

/** Chronological meal timeslots across a day. */
const TIMELINE_SLOTS: SlotMeta[] = [
  {
    slot: 'breakfast',
    label: 'Breakfast',
    time: '8:00 AM',
    shortTime: '8 AM',
    icon: 'sunny-outline',
    tint: '#FFF3D6',
    accent: '#9A6700',
  },
  {
    slot: 'lunch',
    label: 'Lunch',
    time: '12:30 PM',
    shortTime: '12:30 PM',
    icon: 'restaurant-outline',
    tint: '#E4F2E4',
    accent: '#2D6A4F',
  },
  {
    slot: 'snack',
    label: 'Snack',
    time: '3:30 PM',
    shortTime: '3:30 PM',
    icon: 'cafe-outline',
    tint: '#FBE9F0',
    accent: '#A2386B',
  },
  {
    slot: 'dinner',
    label: 'Dinner',
    time: '7:00 PM',
    shortTime: '7 PM',
    icon: 'moon-outline',
    tint: '#E7E3F4',
    accent: '#5B4B9E',
  },
];

function todayDayIndex(): number {
  const dow = new Date().getDay();
  return dow === 0 ? 6 : dow - 1;
}

function formatDayNumber(iso: string): string {
  return String(Number(iso.slice(8, 10)));
}

function formatLongDay(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export interface WeeklyPlannerProps {
  /** Optional callback when a user taps a planned meal card to inspect it. */
  onSelectMeal?: (meal: Meal) => void;
}

export function WeeklyPlanner({ onSelectMeal }: WeeklyPlannerProps) {
  const theme = useTheme();
  const {
    state,
    planMeal,
    removePlannedMeal,
    setPlannedServings,
    markCooked,
    generateShoppingList,
  } = useAppStore();

  const currentWeekStart = useMemo(() => weekStartMonday(new Date()), []);
  const todayIdx = useMemo(() => todayDayIndex(), []);

  const [weekStart, setWeekStart] = useState(currentWeekStart);
  const [selectedDay, setSelectedDay] = useState(todayIdx);
  const [viewMode, setViewMode] = useState<PlannerView>('day');
  const [pickingSlot, setPickingSlot] = useState<{ day: number; slot: MealSlot } | null>(null);
  const [recipeQuery, setRecipeQuery] = useState('');
  const [confirmEntry, setConfirmEntry] = useState<MealPlanEntry | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const plan = planForWeek(state.mealPlans, weekStart);
  const entries = useMemo(() => plan?.entries ?? [], [plan]);
  const isThisWeek = weekStart === currentWeekStart;

  const weekLabel = useMemo(() => {
    const fmt = (iso: string) =>
      new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      });
    return `${fmt(weekStart)} – ${fmt(dayDate(weekStart, 6))}`;
  }, [weekStart]);

  const recipePool = useMemo(() => {
    const seen = new Set<string>();
    const list: Meal[] = [];
    for (const m of [...state.savedRecipes, ...MEAL_CATALOG]) {
      const k = m.name.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      list.push(m);
    }
    const q = recipeQuery.trim().toLowerCase();
    return q ? list.filter((m) => m.name.toLowerCase().includes(q)) : list;
  }, [state.savedRecipes, recipeQuery]);

  const entryFor = (day: number, slot: MealSlot) =>
    entries.find((e) => e.day === day && e.slot === slot);

  const uncookedCount = entries.filter((e) => !e.cookedAt).length;

  const genList = () => {
    const n = generateShoppingList(weekStart);
    setNotice(
      n === 0
        ? "Nothing to add — you're stocked for the week."
        : `Added ${n} item${n === 1 ? '' : 's'} to your shopping list.`,
    );
    if (n > 0) router.push('/(tabs)/list');
  };

  const handlePickRecipe = (meal: Meal) => {
    if (!pickingSlot) return;
    planMeal(meal, weekStart, pickingSlot.day, pickingSlot.slot, meal.servings);
    setPickingSlot(null);
    setRecipeQuery('');
  };

  const selectedIso = dayDate(weekStart, selectedDay);

  return (
    <View style={styles.container}>
      {/* Week navigation + Day/Week view toggle */}
      <Card style={styles.calendarHeaderCard}>
        <View style={styles.weekTopRow}>
          <View style={styles.weekNavGroup}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Previous week"
              onPress={() => {
                setWeekStart((w) => shiftWeek(w, -1));
                setPickingSlot(null);
              }}
              style={[styles.iconBtn, { backgroundColor: theme.backgroundElement }]}
              hitSlop={6}>
              <Ionicons name="chevron-back" size={18} color={Brand.green700} />
            </Pressable>
            <View style={styles.weekTitleWrap}>
              <Text style={[styles.weekTitle, { color: theme.text }]}>{weekLabel}</Text>
              <Text style={[styles.weekSubtitle, { color: theme.textSecondary }]}>
                {entries.length === 0
                  ? 'No meals planned'
                  : `${entries.length} meal${entries.length === 1 ? '' : 's'} planned`}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Next week"
              onPress={() => {
                setWeekStart((w) => shiftWeek(w, 1));
                setPickingSlot(null);
              }}
              style={[styles.iconBtn, { backgroundColor: theme.backgroundElement }]}
              hitSlop={6}>
              <Ionicons name="chevron-forward" size={18} color={Brand.green700} />
            </Pressable>
          </View>

          <View style={styles.headerRight}>
            {!isThisWeek && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Jump to today"
                onPress={() => {
                  setWeekStart(currentWeekStart);
                  setSelectedDay(todayIdx);
                }}
                style={styles.todayChip}>
                <Text style={styles.todayChipText}>Today</Text>
              </Pressable>
            )}
            <View style={[styles.viewSwitch, { backgroundColor: theme.backgroundElement }]}>
              {(['day', 'week'] as PlannerView[]).map((mode) => {
                const active = viewMode === mode;
                return (
                  <Pressable
                    key={mode}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setViewMode(mode)}
                    style={[
                      styles.viewSwitchBtn,
                      active && { backgroundColor: theme.card },
                    ]}>
                    <Text
                      style={[
                        styles.viewSwitchText,
                        { color: active ? Brand.green900 : theme.textSecondary },
                      ]}>
                      {mode === 'day' ? 'Day' : 'Week'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>

        {/* Interactive 7-day calendar strip */}
        <View style={styles.dayStrip}>
          {DAY_LABELS.map((label, day) => {
            const iso = dayDate(weekStart, day);
            const isSelected = viewMode === 'day' && selectedDay === day;
            const isToday = isThisWeek && day === todayIdx;
            return (
              <Pressable
                key={label}
                accessibilityRole="button"
                accessibilityLabel={`${label} ${formatDayNumber(iso)}`}
                accessibilityState={{ selected: isSelected }}
                onPress={() => {
                  setSelectedDay(day);
                  setViewMode('day');
                  setPickingSlot(null);
                }}
                style={[
                  styles.dayCell,
                  {
                    backgroundColor: isSelected
                      ? Brand.green900
                      : isToday
                        ? Brand.green100
                        : 'transparent',
                    borderColor: isSelected
                      ? Brand.green900
                      : isToday
                        ? Brand.green500
                        : theme.border,
                  },
                ]}>
                <Text
                  style={[
                    styles.dayCellName,
                    {
                      color: isSelected
                        ? 'rgba(255,255,255,0.82)'
                        : isToday
                          ? Brand.green700
                          : theme.textSecondary,
                    },
                  ]}>
                  {label}
                </Text>
                <Text
                  style={[
                    styles.dayCellNum,
                    {
                      color: isSelected
                        ? '#FFFFFF'
                        : isToday
                          ? Brand.green900
                          : theme.text,
                    },
                  ]}>
                  {formatDayNumber(iso)}
                </Text>
                <View style={styles.slotPips}>
                  {TIMELINE_SLOTS.map((s) => {
                    const filled = Boolean(entryFor(day, s.slot));
                    return (
                      <View
                        key={s.slot}
                        style={[
                          styles.slotPip,
                          {
                            backgroundColor: filled
                              ? isSelected
                                ? '#FFFFFF'
                                : s.accent
                              : isSelected
                                ? 'rgba(255,255,255,0.25)'
                                : theme.border,
                          },
                        ]}
                      />
                    );
                  })}
                </View>
              </Pressable>
            );
          })}
        </View>
      </Card>

      {notice && (
        <Card style={styles.noticeCard}>
          <Text style={[styles.noticeText, { color: theme.textSecondary }]}>{notice}</Text>
          <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setNotice(null)}>
            <Ionicons name="close" size={14} color={theme.textSecondary} />
          </Pressable>
        </Card>
      )}

      {confirmEntry && (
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
      )}

      {/* Inline quick-pick recipe chooser when tapping an empty timeslot */}
      {pickingSlot && (
        <Card style={[styles.pickerCard, { borderColor: Brand.green500 }]}>
          <View style={styles.pickerHeader}>
            <Text style={[styles.pickerTitle, { color: theme.text }]}>
              Add {TIMELINE_SLOTS.find((s) => s.slot === pickingSlot.slot)?.label} ·{' '}
              {DAY_LABELS[pickingSlot.day]}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close recipe picker"
              onPress={() => {
                setPickingSlot(null);
                setRecipeQuery('');
              }}
              hitSlop={8}>
              <Ionicons name="close" size={18} color={theme.textSecondary} />
            </Pressable>
          </View>
          <TextInput
            value={recipeQuery}
            onChangeText={setRecipeQuery}
            placeholder="Filter recipes…"
            placeholderTextColor={theme.textSecondary}
            style={[
              styles.pickerSearch,
              {
                color: theme.text,
                borderColor: theme.border,
                backgroundColor: theme.background,
              },
            ]}
          />
          <View style={styles.pickerList}>
            {recipePool.slice(0, 6).map((m, idx) => {
              const photo = mealImage(m.id);
              return (
                <Pressable
                  key={m.id}
                  accessibilityRole="button"
                  onPress={() => handlePickRecipe(m)}
                  style={[
                    styles.pickerRow,
                    idx > 0 && {
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: theme.border,
                    },
                  ]}>
                  {photo ? (
                    <Image source={{ uri: photo }} style={styles.pickerThumb} contentFit="cover" />
                  ) : (
                    <View style={[styles.pickerThumb, { backgroundColor: Brand.green100 }]}>
                      <Ionicons name="restaurant-outline" size={16} color={Brand.green700} />
                    </View>
                  )}
                  <View style={styles.pickerRowText}>
                    <Text style={[styles.pickerRowName, { color: theme.text }]} numberOfLines={1}>
                      {m.name}
                    </Text>
                    <Text style={[styles.pickerRowMeta, { color: theme.textSecondary }]}>
                      {mealTotalMinutes(m) > 0 ? `~${mealTotalMinutes(m)}m · ` : ''}
                      {m.servings} servings · {m.ingredients.length} ingredients
                    </Text>
                  </View>
                  <Ionicons name="add-circle" size={22} color={Brand.green700} />
                </Pressable>
              );
            })}
            {recipePool.length === 0 && (
              <Text style={[styles.pickerEmpty, { color: theme.textSecondary }]}>
                No matching recipes. Search in Discover to generate one.
              </Text>
            )}
          </View>
        </Card>
      )}

      {viewMode === 'day' ? (
        /* Day Timeline View: chronological timeslots with time rail */
        <View style={styles.timelineWrap}>
          <View style={styles.selectedDayHeader}>
            <Text style={[styles.selectedDayTitle, { color: theme.text }]}>
              {formatLongDay(selectedIso)}
            </Text>
            {isThisWeek && selectedDay === todayIdx && <Badge label="Today" tone="green" />}
          </View>

          {TIMELINE_SLOTS.map((meta, idx) => {
            const entry = entryFor(selectedDay, meta.slot);
            const isLast = idx === TIMELINE_SLOTS.length - 1;
            const photo = entry ? mealImage(entry.meal.id) : undefined;
            const isPicking =
              pickingSlot?.day === selectedDay && pickingSlot?.slot === meta.slot;

            return (
              <View key={meta.slot} style={styles.timelineRow}>
                {/* Left time rail */}
                <View style={styles.timeRail}>
                  <Text style={[styles.timeText, { color: theme.textSecondary }]}>
                    {meta.shortTime}
                  </Text>
                  <View style={[styles.railDot, { backgroundColor: meta.accent }]} />
                  {!isLast && (
                    <View style={[styles.railLine, { backgroundColor: theme.border }]} />
                  )}
                </View>

                {/* Right slot card */}
                <View style={styles.slotCardWrap}>
                  {entry ? (
                    <Card
                      style={[
                        styles.slotCard,
                        { borderLeftWidth: 4, borderLeftColor: meta.accent },
                      ]}>
                      <View style={styles.slotCardTop}>
                        <View style={[styles.slotPill, { backgroundColor: meta.tint }]}>
                          <Ionicons name={meta.icon} size={12} color={meta.accent} />
                          <Text style={[styles.slotPillText, { color: meta.accent }]}>
                            {meta.label} · {meta.time}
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
                              style={[styles.miniBtn, { backgroundColor: '#FBE7E0' }]}
                              onPress={() => removePlannedMeal(weekStart, entry.id)}>
                              <Ionicons name="close" size={15} color={Brand.red} />
                            </Pressable>
                          </View>
                        )}
                      </View>

                      <Pressable
                        disabled={!onSelectMeal}
                        onPress={() => onSelectMeal?.(entry.meal)}
                        style={styles.mealBody}>
                        {photo ? (
                          <Image
                            source={{ uri: photo }}
                            style={styles.mealThumb}
                            contentFit="cover"
                          />
                        ) : (
                          <View style={[styles.mealThumb, { backgroundColor: meta.tint }]}>
                            <Ionicons name={meta.icon} size={20} color={meta.accent} />
                          </View>
                        )}
                        <View style={styles.mealInfo}>
                          <Text style={[styles.mealName, { color: theme.text }]} numberOfLines={2}>
                            {entry.meal.name}
                          </Text>
                          <Text style={[styles.mealMeta, { color: theme.textSecondary }]}>
                            {mealTotalMinutes(entry.meal) > 0
                              ? `~${mealTotalMinutes(entry.meal)}m · `
                              : ''}
                            {entry.meal.ingredients.length} ingredients
                          </Text>
                        </View>
                      </Pressable>

                      {!entry.cookedAt && (
                        <View style={[styles.servRow, { borderTopColor: theme.border }]}>
                          <Text style={[styles.mealMeta, { color: theme.textSecondary }]}>
                            Servings
                          </Text>
                          <View style={styles.servControls}>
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
                        </View>
                      )}
                    </Card>
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Add ${meta.label} on ${DAY_LABELS[selectedDay]}`}
                      onPress={() =>
                        setPickingSlot(
                          isPicking ? null : { day: selectedDay, slot: meta.slot },
                        )
                      }
                      style={({ pressed }) => [
                        styles.emptySlot,
                        {
                          backgroundColor: isPicking ? Brand.green100 : theme.card,
                          borderColor: isPicking ? Brand.green500 : theme.border,
                        },
                        pressed && { opacity: 0.78 },
                      ]}>
                      <View style={[styles.emptySlotIcon, { backgroundColor: meta.tint }]}>
                        <Ionicons name={meta.icon} size={16} color={meta.accent} />
                      </View>
                      <View style={styles.emptySlotText}>
                        <Text style={[styles.emptySlotLabel, { color: theme.text }]}>
                          {meta.label}
                        </Text>
                        <Text style={[styles.emptySlotHint, { color: theme.textSecondary }]}>
                          {meta.time} · Tap to schedule a meal
                        </Text>
                      </View>
                      <Ionicons name="add-circle-outline" size={20} color={Brand.green700} />
                    </Pressable>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      ) : (
        /* Week Calendar Grid View: Mon–Sun columns × 4 meal timeslot rows */
        <Card style={styles.gridCard}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.gridTable}>
              {/* Header row: blank corner + Mon..Sun */}
              <View style={styles.gridRow}>
                <View style={styles.gridSlotCol} />
                {DAY_LABELS.map((label, day) => {
                  const iso = dayDate(weekStart, day);
                  const isToday = isThisWeek && day === todayIdx;
                  return (
                    <Pressable
                      key={label}
                      accessibilityRole="button"
                      onPress={() => {
                        setSelectedDay(day);
                        setViewMode('day');
                      }}
                      style={[
                        styles.gridDayHead,
                        isToday && { backgroundColor: Brand.green100, borderRadius: Radius.sm },
                      ]}>
                      <Text
                        style={[
                          styles.gridDayLabel,
                          { color: isToday ? Brand.green900 : theme.textSecondary },
                        ]}>
                        {label}
                      </Text>
                      <Text
                        style={[
                          styles.gridDayNum,
                          { color: isToday ? Brand.green900 : theme.text },
                        ]}>
                        {formatDayNumber(iso)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Timeslot rows */}
              {TIMELINE_SLOTS.map((meta) => (
                <View
                  key={meta.slot}
                  style={[
                    styles.gridRow,
                    { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
                  ]}>
                  <View style={styles.gridSlotCol}>
                    <View style={[styles.gridSlotBadge, { backgroundColor: meta.tint }]}>
                      <Ionicons name={meta.icon} size={13} color={meta.accent} />
                    </View>
                    <Text style={[styles.gridSlotLabel, { color: theme.text }]}>
                      {meta.label}
                    </Text>
                    <Text style={[styles.gridSlotTime, { color: theme.textSecondary }]}>
                      {meta.shortTime}
                    </Text>
                  </View>

                  {DAY_LABELS.map((label, day) => {
                    const entry = entryFor(day, meta.slot);
                    return (
                      <Pressable
                        key={`${meta.slot}-${label}`}
                        accessibilityRole="button"
                        onPress={() => {
                          if (entry) {
                            setSelectedDay(day);
                            setViewMode('day');
                          } else {
                            setPickingSlot({ day, slot: meta.slot });
                          }
                        }}
                        style={[
                          styles.gridCell,
                          {
                            backgroundColor: entry ? meta.tint : theme.background,
                            borderColor: entry ? meta.accent + '44' : theme.border,
                          },
                        ]}>
                        {entry ? (
                          <>
                            <Text
                              style={[styles.gridCellName, { color: meta.accent }]}
                              numberOfLines={2}>
                              {entry.meal.name}
                            </Text>
                            {entry.cookedAt && (
                              <Ionicons name="checkmark-circle" size={12} color={Brand.green700} />
                            )}
                          </>
                        ) : (
                          <Ionicons name="add" size={16} color={theme.textSecondary} />
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </View>
          </ScrollView>
        </Card>
      )}

      {/* Generate shopping list CTA */}
      <Button
        title={
          uncookedCount > 0
            ? `Generate shopping list (${uncookedCount} meal${uncookedCount === 1 ? '' : 's'})`
            : 'Generate shopping list'
        }
        icon="cart-outline"
        onPress={genList}
        disabled={uncookedCount === 0}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.three,
  },
  calendarHeaderCard: {
    gap: Spacing.three,
    padding: Spacing.three,
  },
  weekTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    flexWrap: 'wrap',
  },
  weekNavGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  iconBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekTitleWrap: {
    gap: 1,
  },
  weekTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  weekSubtitle: {
    fontSize: 12,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  todayChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
    backgroundColor: Brand.green100,
  },
  todayChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: Brand.green700,
  },
  viewSwitch: {
    flexDirection: 'row',
    borderRadius: Radius.pill,
    padding: 2,
  },
  viewSwitchBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  viewSwitchText: {
    fontSize: 12,
    fontWeight: '700',
  },
  dayStrip: {
    flexDirection: 'row',
    gap: 5,
  },
  dayCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 2,
    borderRadius: Radius.md,
    borderWidth: 1,
    gap: 3,
  },
  dayCellName: {
    fontSize: 11,
    fontWeight: '600',
  },
  dayCellNum: {
    fontSize: 15,
    fontWeight: '800',
  },
  slotPips: {
    flexDirection: 'row',
    gap: 2.5,
    marginTop: 2,
  },
  slotPip: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  noticeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.two,
  },
  noticeText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '500',
  },
  pickerCard: {
    gap: Spacing.two,
    borderWidth: 1.5,
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pickerTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  pickerSearch: {
    borderWidth: 1,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.two + 4,
    paddingVertical: 8,
    fontSize: 14,
  },
  pickerList: {
    gap: 2,
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
  },
  pickerThumb: {
    width: 36,
    height: 36,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerRowText: {
    flex: 1,
    gap: 1,
  },
  pickerRowName: {
    fontSize: 14,
    fontWeight: '700',
  },
  pickerRowMeta: {
    fontSize: 12,
  },
  pickerEmpty: {
    fontSize: 13,
    paddingVertical: Spacing.two,
    textAlign: 'center',
  },
  timelineWrap: {
    gap: Spacing.two,
  },
  selectedDayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  selectedDayTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: Spacing.two,
  },
  timeRail: {
    width: 54,
    alignItems: 'center',
    paddingTop: 10,
  },
  timeText: {
    fontSize: 10.5,
    fontWeight: '700',
    marginBottom: 5,
  },
  railDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
  railLine: {
    width: 1.5,
    flex: 1,
    marginTop: 4,
    minHeight: 24,
  },
  slotCardWrap: {
    flex: 1,
    paddingBottom: Spacing.one,
  },
  slotCard: {
    padding: Spacing.three,
    gap: Spacing.two,
  },
  slotCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  slotPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  slotPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  entryActions: {
    flexDirection: 'row',
    gap: 6,
  },
  miniBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: Brand.green100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mealBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
  },
  mealThumb: {
    width: 48,
    height: 48,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mealInfo: {
    flex: 1,
    gap: 2,
  },
  mealName: {
    fontSize: 15,
    fontWeight: '700',
  },
  mealMeta: {
    fontSize: 12.5,
  },
  servRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  servControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Brand.green100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  servVal: {
    fontSize: 13.5,
    fontWeight: '700',
    minWidth: 18,
    textAlign: 'center',
  },
  emptySlot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
    padding: Spacing.three,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  emptySlotIcon: {
    width: 34,
    height: 34,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptySlotText: {
    flex: 1,
    gap: 1,
  },
  emptySlotLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  emptySlotHint: {
    fontSize: 12,
  },
  gridCard: {
    padding: Spacing.two,
  },
  gridTable: {
    gap: 4,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: 6,
    gap: 6,
  },
  gridSlotCol: {
    width: 68,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  gridSlotBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridSlotLabel: {
    fontSize: 11,
    fontWeight: '700',
  },
  gridSlotTime: {
    fontSize: 10,
  },
  gridDayHead: {
    width: 78,
    alignItems: 'center',
    paddingVertical: 4,
  },
  gridDayLabel: {
    fontSize: 11,
    fontWeight: '700',
  },
  gridDayNum: {
    fontSize: 14,
    fontWeight: '800',
  },
  gridCell: {
    width: 78,
    minHeight: 58,
    borderRadius: Radius.sm,
    borderWidth: 1,
    padding: 6,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  gridCellName: {
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 14,
  },
});
