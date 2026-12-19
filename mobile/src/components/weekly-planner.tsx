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
  DEFAULT_SLOT_TIME,
  dayDate,
  entryTime,
  formatTime12h,
  mealTotalMinutes,
  planForWeek,
  shiftTimeMinutes,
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
  defaultTime: string;
  icon: keyof typeof Ionicons.glyphMap;
  tint: string;
  accent: string;
}

const SLOT_META_LIST: SlotMeta[] = [
  {
    slot: 'breakfast',
    label: 'Breakfast',
    defaultTime: DEFAULT_SLOT_TIME.breakfast,
    icon: 'sunny-outline',
    tint: '#FFF3D6',
    accent: '#9A6700',
  },
  {
    slot: 'lunch',
    label: 'Lunch',
    defaultTime: DEFAULT_SLOT_TIME.lunch,
    icon: 'restaurant-outline',
    tint: '#E4F2E4',
    accent: '#2D6A4F',
  },
  {
    slot: 'snack',
    label: 'Snack',
    defaultTime: DEFAULT_SLOT_TIME.snack,
    icon: 'cafe-outline',
    tint: '#FBE9F0',
    accent: '#A2386B',
  },
  {
    slot: 'dinner',
    label: 'Dinner',
    defaultTime: DEFAULT_SLOT_TIME.dinner,
    icon: 'moon-outline',
    tint: '#E7E3F4',
    accent: '#5B4B9E',
  },
];

const SLOT_META: Record<MealSlot, SlotMeta> = {
  breakfast: SLOT_META_LIST[0],
  lunch: SLOT_META_LIST[1],
  snack: SLOT_META_LIST[2],
  dinner: SLOT_META_LIST[3],
};

const QUICK_TIMES = [
  '07:00',
  '08:00',
  '09:30',
  '10:30',
  '12:00',
  '12:30',
  '14:00',
  '15:30',
  '17:00',
  '18:30',
  '19:00',
  '20:30',
  '21:30',
];

const SNACK_DEFAULT_TIMES = ['15:30', '10:30', '20:30', '17:00', '14:00'];

function nextSnackTime(existingCount: number): string {
  return SNACK_DEFAULT_TIMES[existingCount % SNACK_DEFAULT_TIMES.length];
}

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

function shortTimeLabel(hhmm: string): string {
  const formatted = formatTime12h(hhmm);
  return formatted.replace(':00 ', ' ');
}

interface TimelineItem {
  key: string;
  slot: MealSlot;
  time: string;
  entry?: MealPlanEntry;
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
    setPlannedTime,
    markCooked,
    generateShoppingList,
  } = useAppStore();

  const currentWeekStart = useMemo(() => weekStartMonday(new Date()), []);
  const todayIdx = useMemo(() => todayDayIndex(), []);

  const [weekStart, setWeekStart] = useState(currentWeekStart);
  const [selectedDay, setSelectedDay] = useState(todayIdx);
  const [viewMode, setViewMode] = useState<PlannerView>('day');
  const [pickerState, setPickerState] = useState<{
    day: number;
    slot: MealSlot;
    time: string;
  } | null>(null);
  const [recipeQuery, setRecipeQuery] = useState('');
  const [editingTimeEntryId, setEditingTimeEntryId] = useState<string | null>(null);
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

  const entriesForSlot = (day: number, slot: MealSlot) =>
    entries
      .filter((e) => e.day === day && e.slot === slot)
      .sort((a, b) => entryTime(a).localeCompare(entryTime(b)));

  const openPicker = (day: number, slot: MealSlot) => {
    const snacksToday = entries.filter((e) => e.day === day && e.slot === 'snack').length;
    const defaultTime =
      slot === 'snack' ? nextSnackTime(snacksToday) : DEFAULT_SLOT_TIME[slot];
    setPickerState({ day, slot, time: defaultTime });
    setEditingTimeEntryId(null);
    setRecipeQuery('');
  };

  /** Chronological timeline items for the selected day (all planned meals + empty core slots). */
  const dayTimeline = useMemo<TimelineItem[]>(() => {
    const dayEntries = entries.filter((e) => e.day === selectedDay);
    const items: TimelineItem[] = dayEntries.map((e) => ({
      key: e.id,
      slot: e.slot,
      time: entryTime(e),
      entry: e,
    }));

    const coreSlots: MealSlot[] = ['breakfast', 'lunch', 'dinner'];
    for (const slot of coreSlots) {
      if (!dayEntries.some((e) => e.slot === slot)) {
        items.push({
          key: `empty-${slot}`,
          slot,
          time: DEFAULT_SLOT_TIME[slot],
        });
      }
    }

    if (!dayEntries.some((e) => e.slot === 'snack')) {
      items.push({
        key: 'empty-snack',
        slot: 'snack',
        time: DEFAULT_SLOT_TIME.snack,
      });
    }

    return items.sort((a, b) => a.time.localeCompare(b.time));
  }, [entries, selectedDay]);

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
    if (!pickerState) return;
    planMeal(meal, weekStart, pickerState.day, pickerState.slot, meal.servings, pickerState.time);
    setPickerState(null);
    setRecipeQuery('');
  };

  const handleQuickAddCustom = () => {
    if (!pickerState) return;
    const name = recipeQuery.trim();
    if (!name) return;
    const customMeal: Meal = {
      id: `custom-${Date.now()}`,
      name,
      servings: 1,
      prepMinutes: 0,
      source: 'saved',
      ingredients: [],
    };
    planMeal(customMeal, weekStart, pickerState.day, pickerState.slot, 1, pickerState.time);
    setPickerState(null);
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
                setPickerState(null);
                setEditingTimeEntryId(null);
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
                setPickerState(null);
                setEditingTimeEntryId(null);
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
                  setPickerState(null);
                  setEditingTimeEntryId(null);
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
                  {SLOT_META_LIST.map((s) => {
                    const filled = entriesForSlot(day, s.slot).length > 0;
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

      {/* Inline meal/snack composer: pick slot, time, and recipe or custom meal name */}
      {pickerState && (
        <Card style={[styles.pickerCard, { borderColor: Brand.green500 }]}>
          <View style={styles.pickerHeader}>
            <Text style={[styles.pickerTitle, { color: theme.text }]}>
              Add {SLOT_META[pickerState.slot].label} · {DAY_LABELS[pickerState.day]}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close meal picker"
              onPress={() => {
                setPickerState(null);
                setRecipeQuery('');
              }}
              hitSlop={8}>
              <Ionicons name="close" size={18} color={theme.textSecondary} />
            </Pressable>
          </View>

          {/* Slot selector */}
          <View style={styles.pickerSlotRow}>
            {SLOT_META_LIST.map((s) => {
              const active = pickerState.slot === s.slot;
              return (
                <Pressable
                  key={s.slot}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    const snacksToday = entries.filter(
                      (e) => e.day === pickerState.day && e.slot === 'snack',
                    ).length;
                    setPickerState({
                      ...pickerState,
                      slot: s.slot,
                      time:
                        s.slot === 'snack'
                          ? nextSnackTime(snacksToday)
                          : DEFAULT_SLOT_TIME[s.slot],
                    });
                  }}
                  style={[
                    styles.pickerSlotChip,
                    {
                      backgroundColor: active ? s.tint : theme.backgroundElement,
                      borderColor: active ? s.accent : theme.border,
                    },
                  ]}>
                  <Ionicons
                    name={s.icon}
                    size={13}
                    color={active ? s.accent : theme.textSecondary}
                  />
                  <Text
                    style={[
                      styles.pickerSlotText,
                      { color: active ? s.accent : theme.textSecondary },
                    ]}>
                    {s.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Time selector */}
          <View style={styles.pickerTimeRow}>
            <View style={styles.timeStepper}>
              <Ionicons name="time-outline" size={15} color={theme.textSecondary} />
              <Text style={[styles.pickerTimeLabel, { color: theme.textSecondary }]}>Time</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="15 minutes earlier"
                onPress={() =>
                  setPickerState({
                    ...pickerState,
                    time: shiftTimeMinutes(pickerState.time, -15),
                  })
                }
                style={[styles.timeStepBtn, { backgroundColor: theme.backgroundElement }]}>
                <Text style={[styles.timeStepBtnText, { color: theme.text }]}>-15m</Text>
              </Pressable>
              <Text style={[styles.timeValueText, { color: theme.text }]}>
                {formatTime12h(pickerState.time)}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="15 minutes later"
                onPress={() =>
                  setPickerState({
                    ...pickerState,
                    time: shiftTimeMinutes(pickerState.time, 15),
                  })
                }
                style={[styles.timeStepBtn, { backgroundColor: theme.backgroundElement }]}>
                <Text style={[styles.timeStepBtnText, { color: theme.text }]}>+15m</Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.pickerSearchRow}>
            <TextInput
              value={recipeQuery}
              onChangeText={setRecipeQuery}
              placeholder="Search recipes or type any meal/snack…"
              placeholderTextColor={theme.textSecondary}
              returnKeyType="done"
              onSubmitEditing={handleQuickAddCustom}
              style={[
                styles.pickerSearch,
                {
                  color: theme.text,
                  borderColor: theme.border,
                  backgroundColor: theme.background,
                },
              ]}
            />
            {recipeQuery.trim().length > 0 && (
              <Button
                title="Add"
                icon="add"
                compact
                onPress={handleQuickAddCustom}
              />
            )}
          </View>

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
                No saved recipe matches — tap Add above to schedule &ldquo;{recipeQuery.trim()}&rdquo;.
              </Text>
            )}
          </View>
        </Card>
      )}

      {viewMode === 'day' ? (
        /* Day Timeline View: chronological meals & snacks with editable times */
        <View style={styles.timelineWrap}>
          <View style={styles.selectedDayHeader}>
            <View style={styles.selectedDayLeft}>
              <Text style={[styles.selectedDayTitle, { color: theme.text }]}>
                {formatLongDay(selectedIso)}
              </Text>
              {isThisWeek && selectedDay === todayIdx && <Badge label="Today" tone="green" />}
            </View>
            <View style={styles.dayHeaderActions}>
              <Button
                title="Add snack"
                variant="ghost"
                icon="cafe-outline"
                compact
                onPress={() => openPicker(selectedDay, 'snack')}
              />
              <Button
                title="Add meal"
                icon="add"
                compact
                onPress={() => openPicker(selectedDay, 'dinner')}
              />
            </View>
          </View>

          {dayTimeline.map((item, idx) => {
            const meta = SLOT_META[item.slot];
            const entry = item.entry;
            const isLast = idx === dayTimeline.length - 1;
            const photo = entry ? mealImage(entry.meal.id) : undefined;
            const isEditingTime = Boolean(entry && editingTimeEntryId === entry.id);
            const isPicking =
              !entry &&
              pickerState?.day === selectedDay &&
              pickerState?.slot === item.slot;

            return (
              <View key={item.key} style={styles.timelineRow}>
                {/* Left time rail */}
                <View style={styles.timeRail}>
                  <Text style={[styles.timeText, { color: theme.textSecondary }]}>
                    {shortTimeLabel(item.time)}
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
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Change time for ${entry.meal.name}`}
                          onPress={() =>
                            setEditingTimeEntryId(isEditingTime ? null : entry.id)
                          }
                          style={[styles.slotPill, { backgroundColor: meta.tint }]}>
                          <Ionicons name={meta.icon} size={12} color={meta.accent} />
                          <Text style={[styles.slotPillText, { color: meta.accent }]}>
                            {meta.label} · {formatTime12h(item.time)}
                          </Text>
                          <Ionicons
                            name={isEditingTime ? 'chevron-up' : 'time-outline'}
                            size={12}
                            color={meta.accent}
                          />
                        </Pressable>

                        <View style={styles.entryActions}>
                          {entry.cookedAt ? (
                            <Badge label="Cooked" tone="green" />
                          ) : (
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Mark ${entry.meal.name} cooked`}
                              style={styles.miniBtn}
                              onPress={() => setConfirmEntry(entry)}>
                              <Ionicons name="checkmark" size={15} color={Brand.green700} />
                            </Pressable>
                          )}
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Delete ${entry.meal.name}`}
                            style={[styles.miniBtn, { backgroundColor: '#FBE7E0' }]}
                            onPress={() => {
                              if (editingTimeEntryId === entry.id) setEditingTimeEntryId(null);
                              removePlannedMeal(weekStart, entry.id);
                            }}>
                            <Ionicons name="trash-outline" size={14} color={Brand.red} />
                          </Pressable>
                        </View>
                      </View>

                      {isEditingTime && (
                        <View
                          style={[
                            styles.timeEditorBox,
                            {
                              backgroundColor: theme.backgroundElement,
                              borderColor: theme.border,
                            },
                          ]}>
                          <View style={styles.timeStepper}>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel="Move 15 minutes earlier"
                              onPress={() =>
                                setPlannedTime(
                                  weekStart,
                                  entry.id,
                                  shiftTimeMinutes(item.time, -15),
                                )
                              }
                              style={[styles.timeStepBtn, { backgroundColor: theme.card }]}>
                              <Text style={[styles.timeStepBtnText, { color: theme.text }]}>
                                -15m
                              </Text>
                            </Pressable>
                            <Text style={[styles.timeValueText, { color: theme.text }]}>
                              {formatTime12h(item.time)}
                            </Text>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel="Move 15 minutes later"
                              onPress={() =>
                                setPlannedTime(
                                  weekStart,
                                  entry.id,
                                  shiftTimeMinutes(item.time, 15),
                                )
                              }
                              style={[styles.timeStepBtn, { backgroundColor: theme.card }]}>
                              <Text style={[styles.timeStepBtnText, { color: theme.text }]}>
                                +15m
                              </Text>
                            </Pressable>
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => setEditingTimeEntryId(null)}
                              style={styles.timeDoneBtn}>
                              <Text style={styles.timeDoneText}>Done</Text>
                            </Pressable>
                          </View>
                          <View style={styles.presetRow}>
                            {QUICK_TIMES.map((t) => {
                              const active = t === item.time;
                              return (
                                <Pressable
                                  key={t}
                                  accessibilityRole="button"
                                  accessibilityState={{ selected: active }}
                                  onPress={() => setPlannedTime(weekStart, entry.id, t)}
                                  style={[
                                    styles.presetChip,
                                    {
                                      backgroundColor: active ? Brand.green900 : theme.card,
                                      borderColor: active ? Brand.green900 : theme.border,
                                    },
                                  ]}>
                                  <Text
                                    style={[
                                      styles.presetText,
                                      { color: active ? '#FFFFFF' : theme.textSecondary },
                                    ]}>
                                    {shortTimeLabel(t)}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                        </View>
                      )}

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
                            {entry.meal.ingredients.length > 0
                              ? `${entry.meal.ingredients.length} ingredients`
                              : 'Quick meal'}
                          </Text>
                        </View>
                      </Pressable>

                      {!entry.cookedAt && (
                        <View style={[styles.servRow, { borderTopColor: theme.border }]}>
                          <Text style={[styles.servLabel, { color: theme.textSecondary }]}>
                            Servings
                          </Text>
                          <View style={styles.stepper}>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel="Fewer servings"
                              style={[
                                styles.stepBtn,
                                { backgroundColor: theme.backgroundElement },
                              ]}
                              onPress={() =>
                                setPlannedServings(weekStart, entry.id, entry.servings - 1)
                              }>
                              <Ionicons name="remove" size={14} color={theme.text} />
                            </Pressable>
                            <Text style={[styles.servCount, { color: theme.text }]}>
                              {entry.servings}
                            </Text>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel="More servings"
                              style={[
                                styles.stepBtn,
                                { backgroundColor: theme.backgroundElement },
                              ]}
                              onPress={() =>
                                setPlannedServings(weekStart, entry.id, entry.servings + 1)
                              }>
                              <Ionicons name="add" size={14} color={theme.text} />
                            </Pressable>
                          </View>
                        </View>
                      )}
                    </Card>
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Add ${meta.label} on ${DAY_LABELS[selectedDay]}`}
                      onPress={() => openPicker(selectedDay, meta.slot)}
                      style={[
                        styles.emptySlot,
                        {
                          borderColor: isPicking ? Brand.green500 : theme.border,
                          backgroundColor: isPicking ? Brand.green100 : theme.card,
                        },
                      ]}>
                      <View style={[styles.emptySlotIcon, { backgroundColor: meta.tint }]}>
                        <Ionicons name={meta.icon} size={16} color={meta.accent} />
                      </View>
                      <View style={styles.emptySlotText}>
                        <Text style={[styles.emptySlotTitle, { color: theme.text }]}>
                          {meta.label}
                        </Text>
                        <Text style={[styles.emptySlotTime, { color: theme.textSecondary }]}>
                          {formatTime12h(item.time)} · Tap to plan
                        </Text>
                      </View>
                      <Ionicons name="add-circle-outline" size={22} color={Brand.green700} />
                    </Pressable>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      ) : (
        /* Week Calendar Grid View: 7 days × meal timeslots (supports multiple snacks per day) */
        <Card style={styles.weekGridCard}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.gridTable}>
              {/* Header row */}
              <View style={styles.gridHeaderRow}>
                <View style={styles.gridTimeCol} />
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
                        styles.gridDayHeader,
                        isToday && { backgroundColor: Brand.green100, borderRadius: Radius.sm },
                      ]}>
                      <Text
                        style={[
                          styles.gridDayName,
                          { color: isToday ? Brand.green700 : theme.textSecondary },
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
              {SLOT_META_LIST.map((meta) => (
                <View
                  key={meta.slot}
                  style={[styles.gridRow, { borderTopColor: theme.border }]}>
                  <View style={styles.gridTimeCol}>
                    <Ionicons name={meta.icon} size={14} color={meta.accent} />
                    <Text style={[styles.gridSlotName, { color: theme.text }]}>
                      {meta.slot === 'snack' ? 'Snacks' : meta.label}
                    </Text>
                    <Text style={[styles.gridSlotTime, { color: theme.textSecondary }]}>
                      {shortTimeLabel(meta.defaultTime)}
                    </Text>
                  </View>
                  {DAY_LABELS.map((label, day) => {
                    const slotEntries = entriesForSlot(day, meta.slot);
                    return (
                      <View
                        key={`${meta.slot}-${label}`}
                        style={[
                          styles.gridCell,
                          {
                            borderColor: theme.border,
                            backgroundColor:
                              slotEntries.length > 0 ? meta.tint : theme.backgroundElement,
                          },
                        ]}>
                        {slotEntries.map((entry) => (
                          <View key={entry.id} style={styles.gridEntryRow}>
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => {
                                setSelectedDay(day);
                                setViewMode('day');
                              }}
                              style={styles.gridEntryBtn}>
                              <Text
                                style={[styles.gridCellTime, { color: meta.accent }]}
                                numberOfLines={1}>
                                {shortTimeLabel(entryTime(entry))}
                              </Text>
                              <Text
                                style={[styles.gridCellMeal, { color: meta.accent }]}
                                numberOfLines={2}>
                                {entry.meal.name}
                              </Text>
                            </Pressable>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Delete ${entry.meal.name}`}
                              hitSlop={4}
                              onPress={() => removePlannedMeal(weekStart, entry.id)}>
                              <Ionicons name="close-circle" size={14} color={meta.accent} />
                            </Pressable>
                          </View>
                        ))}
                        {(slotEntries.length === 0 || meta.slot === 'snack') && (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Add ${meta.label} on ${label}`}
                            onPress={() => openPicker(day, meta.slot)}
                            style={styles.gridAddBtn}>
                            <Ionicons name="add" size={15} color={theme.textSecondary} />
                          </Pressable>
                        )}
                      </View>
                    );
                  })}
                </View>
              ))}
            </View>
          </ScrollView>
        </Card>
      )}

      {/* Shopping list generation CTA */}
      <Card style={styles.ctaCard}>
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
        <Text style={[styles.ctaNote, { color: theme.textSecondary }]}>
          Combines ingredients across the week and subtracts what&apos;s in your fridge.
        </Text>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.three,
  },
  calendarHeaderCard: {
    gap: Spacing.three,
    paddingVertical: Spacing.three,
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
    width: 32,
    height: 32,
    borderRadius: Radius.sm,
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
    fontSize: 11.5,
    fontWeight: '500',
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
    color: Brand.green900,
  },
  viewSwitch: {
    flexDirection: 'row',
    borderRadius: Radius.sm,
    padding: 2,
    gap: 2,
  },
  viewSwitchBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.sm - 2,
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
    borderWidth: StyleSheet.hairlineWidth,
    gap: 3,
  },
  dayCellName: {
    fontSize: 10.5,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  dayCellNum: {
    fontSize: 15,
    fontWeight: '700',
  },
  slotPips: {
    flexDirection: 'row',
    gap: 2.5,
    marginTop: 2,
  },
  slotPip: {
    width: 4.5,
    height: 4.5,
    borderRadius: 2.25,
  },
  noticeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingVertical: Spacing.two + 2,
  },
  noticeText: {
    fontSize: 13,
    flex: 1,
  },
  pickerCard: {
    gap: Spacing.two + 2,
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
  pickerSlotRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  pickerSlotChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  pickerSlotText: {
    fontSize: 12,
    fontWeight: '600',
  },
  pickerTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pickerTimeLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  pickerSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  pickerSearch: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
  },
  pickerList: {
    gap: 0,
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
    paddingVertical: Spacing.two,
  },
  pickerThumb: {
    width: 38,
    height: 38,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerRowText: {
    flex: 1,
    gap: 2,
  },
  pickerRowName: {
    fontSize: 14,
    fontWeight: '600',
  },
  pickerRowMeta: {
    fontSize: 12,
  },
  pickerEmpty: {
    fontSize: 13,
    paddingVertical: Spacing.two,
  },
  timelineWrap: {
    gap: 0,
  },
  selectedDayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.two,
    marginBottom: Spacing.two + 2,
  },
  selectedDayLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  selectedDayTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  dayHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: Spacing.two + 2,
  },
  timeRail: {
    width: 60,
    alignItems: 'center',
    paddingTop: 12,
  },
  timeText: {
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 6,
    textAlign: 'center',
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
    minHeight: 16,
  },
  slotCardWrap: {
    flex: 1,
    paddingBottom: Spacing.two + 4,
  },
  slotCard: {
    gap: Spacing.two + 2,
    paddingVertical: Spacing.two + 4,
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
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  slotPillText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  entryActions: {
    flexDirection: 'row',
    alignItems: 'center',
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
  timeEditorBox: {
    borderRadius: Radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.two,
    gap: Spacing.two,
  },
  timeStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    flexWrap: 'wrap',
  },
  timeStepBtn: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: Radius.sm,
  },
  timeStepBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  timeValueText: {
    fontSize: 13.5,
    fontWeight: '700',
    minWidth: 68,
    textAlign: 'center',
  },
  timeDoneBtn: {
    marginLeft: 'auto',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.sm,
    backgroundColor: Brand.green100,
  },
  timeDoneText: {
    fontSize: 12,
    fontWeight: '700',
    color: Brand.green900,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  presetChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  presetText: {
    fontSize: 11,
    fontWeight: '600',
  },
  mealBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  mealThumb: {
    width: 52,
    height: 52,
    borderRadius: Radius.md,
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
  servLabel: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  stepBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  servCount: {
    minWidth: 18,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '700',
  },
  emptySlot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
    paddingVertical: 11,
    paddingHorizontal: Spacing.three,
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
  emptySlotTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  emptySlotTime: {
    fontSize: 12,
  },
  weekGridCard: {
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: Spacing.three,
  },
  gridTable: {
    minWidth: 660,
    gap: 0,
  },
  gridHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingBottom: Spacing.two,
    gap: 6,
  },
  gridTimeCol: {
    width: 74,
    gap: 2,
    paddingRight: 4,
  },
  gridDayHeader: {
    width: 80,
    alignItems: 'center',
    paddingVertical: 5,
    gap: 1,
  },
  gridDayName: {
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  gridDayNum: {
    fontSize: 14,
    fontWeight: '700',
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  gridSlotName: {
    fontSize: 12,
    fontWeight: '700',
  },
  gridSlotTime: {
    fontSize: 10.5,
  },
  gridCell: {
    width: 80,
    minHeight: 56,
    borderRadius: Radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 5,
    gap: 4,
    justifyContent: 'center',
  },
  gridEntryRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 2,
  },
  gridEntryBtn: {
    flex: 1,
    gap: 1,
  },
  gridCellTime: {
    fontSize: 9.5,
    fontWeight: '700',
    opacity: 0.8,
  },
  gridCellMeal: {
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 13.5,
  },
  gridAddBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
  },
  ctaCard: {
    gap: Spacing.two,
  },
  ctaNote: {
    fontSize: 12,
    textAlign: 'center',
  },
});
