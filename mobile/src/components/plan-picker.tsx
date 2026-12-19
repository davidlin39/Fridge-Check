import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Brand, Radius, Spacing } from '@/constants/theme';
import {
  DAY_LABELS,
  dayDate,
  planForWeek,
  shiftWeek,
  weekStartMonday,
} from '@/domain/planner';
import type { Meal, MealPlan, MealSlot } from '@/domain/types';
import { useTheme } from '@/hooks/use-theme';

const SLOT_META: {
  key: MealSlot;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { key: 'breakfast', label: 'Breakfast', icon: 'sunny-outline' },
  { key: 'lunch', label: 'Lunch', icon: 'partly-sunny-outline' },
  { key: 'dinner', label: 'Dinner', icon: 'moon-outline' },
  { key: 'snack', label: 'Snack', icon: 'cafe-outline' },
];

const SLOT_ROWS: (typeof SLOT_META)[] = [
  SLOT_META.slice(0, 2),
  SLOT_META.slice(2, 4),
];

function todayMondayIndex(d: Date): number {
  return (d.getDay() + 6) % 7;
}

function formatWeekRange(weekStart: string): string {
  const fmt = (iso: string) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
  return `${fmt(weekStart)} – ${fmt(dayDate(weekStart, 6))}`;
}

function dayNumber(weekStart: string, day: number): string {
  return String(Number(dayDate(weekStart, day).slice(8, 10)));
}

function sameMealName(a: Meal, b: Meal): boolean {
  return a.name.trim().toLowerCase() === b.name.trim().toLowerCase();
}

export interface PlanPickerProps {
  meal: Meal;
  servings: number;
  mealPlans: MealPlan[];
  onPlan: (weekStart: string, day: number, slot: MealSlot) => void;
  onRemove: (weekStart: string, entryId: string) => void;
  onOpenPlanner: () => void;
  onClose: () => void;
}

export function PlanPicker({
  meal,
  servings,
  mealPlans,
  onPlan,
  onRemove,
  onOpenPlanner,
  onClose,
}: PlanPickerProps) {
  const theme = useTheme();
  const thisWeekStart = useMemo(() => weekStartMonday(new Date()), []);
  const nextWeekStart = useMemo(() => shiftWeek(thisWeekStart, 1), [thisWeekStart]);
  const todayIdx = useMemo(() => todayMondayIndex(new Date()), []);

  const [weekStart, setWeekStart] = useState(thisWeekStart);
  const [selectedDay, setSelectedDay] = useState(todayIdx);
  const [selectedSlot, setSelectedSlot] = useState<MealSlot>('dinner');

  const plan = planForWeek(mealPlans, weekStart);
  const entries = useMemo(() => plan?.entries ?? [], [plan]);

  const weekLabel = useMemo(() => formatWeekRange(weekStart), [weekStart]);
  const weekTag =
    weekStart === thisWeekStart
      ? 'This week'
      : weekStart === nextWeekStart
        ? 'Next week'
        : null;

  const existingInSelected =
    selectedSlot === 'snack'
      ? undefined
      : entries.find((e) => e.day === selectedDay && e.slot === selectedSlot);
  const isSameMealInSelected = Boolean(
    existingInSelected && sameMealName(existingInSelected.meal, meal),
  );
  const thisMealEntries = useMemo(
    () =>
      entries
        .filter((e) => sameMealName(e.meal, meal))
        .sort((a, b) => a.day - b.day),
    [entries, meal],
  );

  const goWeek = (delta: number) => {
    const next = shiftWeek(weekStart, delta);
    setWeekStart(next);
    setSelectedDay(next === thisWeekStart ? todayIdx : 0);
  };

  const slotLabel =
    SLOT_META.find((s) => s.key === selectedSlot)?.label ?? selectedSlot;
  const daySlotTitle = `${DAY_LABELS[selectedDay]} ${slotLabel}`;

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.backgroundElement, borderColor: theme.border },
      ]}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Ionicons name="calendar-outline" size={16} color={theme.tint} />
          <Text style={[styles.title, { color: theme.text }]}>Add to meal plan</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close meal plan picker"
          hitSlop={8}
          onPress={onClose}>
          <Ionicons name="close" size={18} color={theme.textSecondary} />
        </Pressable>
      </View>

      <View style={styles.weekNav}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous week"
          hitSlop={8}
          style={[styles.weekBtn, { backgroundColor: theme.card, borderColor: theme.border }]}
          onPress={() => goWeek(-1)}>
          <Ionicons name="chevron-back" size={16} color={theme.tint} />
        </Pressable>
        <View style={styles.weekCenter}>
          <Text style={[styles.weekText, { color: theme.text }]}>{weekLabel}</Text>
          {weekTag && <Badge label={weekTag} tone="green" />}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next week"
          hitSlop={8}
          style={[styles.weekBtn, { backgroundColor: theme.card, borderColor: theme.border }]}
          onPress={() => goWeek(1)}>
          <Ionicons name="chevron-forward" size={16} color={theme.tint} />
        </Pressable>
      </View>

      <View style={styles.dayStrip}>
        {DAY_LABELS.map((label, day) => {
          const active = day === selectedDay;
          const dayEntries = entries.filter((e) => e.day === day);
          const hasThisMeal = dayEntries.some((e) => sameMealName(e.meal, meal));
          const hasOtherMeal = dayEntries.length > 0 && !hasThisMeal;
          return (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={`${label} ${dayNumber(weekStart, day)}`}
              accessibilityState={{ selected: active }}
              onPress={() => setSelectedDay(day)}
              style={[
                styles.dayCell,
                {
                  backgroundColor: active ? Brand.green900 : theme.card,
                  borderColor: active ? Brand.green900 : theme.border,
                },
              ]}>
              <Text
                style={[
                  styles.dayLabel,
                  { color: active ? '#FFFFFF' : theme.textSecondary },
                ]}>
                {label}
              </Text>
              <Text
                style={[
                  styles.dayNum,
                  { color: active ? '#FFFFFF' : theme.text },
                ]}>
                {dayNumber(weekStart, day)}
              </Text>
              <View
                style={[
                  styles.dayDot,
                  hasThisMeal
                    ? { backgroundColor: active ? '#FFFFFF' : Brand.green500 }
                    : hasOtherMeal
                      ? { backgroundColor: active ? 'rgba(255,255,255,0.65)' : Brand.amber }
                      : styles.dayDotEmpty,
                ]}
              />
            </Pressable>
          );
        })}
      </View>

      <View style={styles.slotGrid}>
        {SLOT_ROWS.map((row, rowIdx) => (
          <View key={rowIdx} style={styles.slotRow}>
            {row.map((s) => {
              const active = s.key === selectedSlot;
              const slotEntries = entries.filter(
                (e) => e.day === selectedDay && e.slot === s.key,
              );
              const entry =
                slotEntries.find((e) => sameMealName(e.meal, meal)) ?? slotEntries[0];
              const isThis = Boolean(entry && sameMealName(entry.meal, meal));
              const isSnack = s.key === 'snack';
              return (
                <Pressable
                  key={s.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setSelectedSlot(s.key)}
                  style={[
                    styles.slotCard,
                    {
                      backgroundColor: active ? theme.backgroundSelected : theme.card,
                      borderColor: active ? theme.tint : theme.border,
                    },
                  ]}>
                  <View style={styles.slotTop}>
                    <Ionicons
                      name={isThis ? 'checkmark-circle' : s.icon}
                      size={16}
                      color={isThis ? Brand.green700 : active ? theme.tint : theme.textSecondary}
                    />
                    <Text
                      style={[
                        styles.slotTitle,
                        { color: active ? theme.text : theme.text },
                      ]}>
                      {s.label}
                    </Text>
                  </View>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.slotStatus,
                      {
                        color: isThis
                          ? Brand.green700
                          : entry
                            ? Brand.amber
                            : theme.textSecondary,
                      },
                    ]}>
                    {isSnack && slotEntries.length > 0
                      ? `${slotEntries.length} snack${slotEntries.length === 1 ? '' : 's'} · add more`
                      : isThis
                        ? `Planned · ${entry!.servings} srv`
                        : entry
                          ? entry.meal.name
                          : 'Available'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      {existingInSelected && !isSameMealInSelected && (
        <View style={styles.replaceHint}>
          <Ionicons name="swap-horizontal-outline" size={14} color={Brand.amber} />
          <Text style={[styles.replaceHintText, { color: theme.textSecondary }]}>
            Replaces &ldquo;{existingInSelected.meal.name}&rdquo; in {daySlotTitle}
          </Text>
        </View>
      )}

      <View style={styles.footer}>
        {isSameMealInSelected && existingInSelected ? (
          <>
            {existingInSelected.servings !== servings && (
              <Button
                title={`Update (${servings} srv)`}
                compact
                icon="checkmark-outline"
                onPress={() => onPlan(weekStart, selectedDay, selectedSlot)}
              />
            )}
            <Button
              title={`Remove from ${daySlotTitle}`}
              variant="danger"
              compact
              icon="trash-outline"
              onPress={() => onRemove(weekStart, existingInSelected.id)}
            />
          </>
        ) : (
          <Button
            title={
              existingInSelected
                ? `Replace ${daySlotTitle}`
                : `Add to ${daySlotTitle}`
            }
            compact
            icon="calendar-outline"
            onPress={() => onPlan(weekStart, selectedDay, selectedSlot)}
          />
        )}
        <Button
          title="Open planner"
          variant="ghost"
          compact
          icon="open-outline"
          onPress={onOpenPlanner}
        />
      </View>

      {thisMealEntries.length > 0 && (
        <View style={[styles.plannedRow, { borderTopColor: theme.border }]}>
          <Text style={[styles.plannedLabel, { color: theme.textSecondary }]}>
            Planned:
          </Text>
          {thisMealEntries.map((entry) => {
            const label =
              SLOT_META.find((s) => s.key === entry.slot)?.label ?? entry.slot;
            return (
              <Pressable
                key={entry.id}
                accessibilityRole="button"
                accessibilityLabel={`Remove from ${DAY_LABELS[entry.day]} ${label}`}
                onPress={() => onRemove(weekStart, entry.id)}
                style={styles.plannedChip}>
                <Text style={styles.plannedChipText}>
                  {DAY_LABELS[entry.day]} {label}
                </Text>
                <Ionicons name="close" size={12} color={Brand.green900} />
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.three,
    gap: Spacing.two + 2,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: {
    fontSize: 14,
    fontWeight: '700',
  },
  weekNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  weekBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  weekText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  dayStrip: {
    flexDirection: 'row',
    gap: 4,
  },
  dayCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
    paddingHorizontal: 2,
    borderRadius: Radius.sm,
    borderWidth: 1,
    gap: 2,
  },
  dayLabel: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  dayNum: {
    fontSize: 13,
    fontWeight: '700',
  },
  dayDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    marginTop: 1,
  },
  dayDotEmpty: {
    backgroundColor: 'transparent',
  },
  slotGrid: {
    gap: Spacing.two,
  },
  slotRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  slotCard: {
    flex: 1,
    borderRadius: Radius.sm,
    borderWidth: 1.5,
    paddingVertical: 9,
    paddingHorizontal: 10,
    gap: 3,
  },
  slotTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  slotTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  slotStatus: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  replaceHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  replaceHintText: {
    fontSize: 12,
    flex: 1,
  },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  plannedRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    paddingTop: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  plannedLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  plannedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Brand.green100,
    borderRadius: Radius.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  plannedChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Brand.green900,
  },
});
