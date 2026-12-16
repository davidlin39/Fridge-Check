/**
 * "Mark as cooked" confirmation — lists the exact inventory deductions a
 * cook event will make, lets the user adjust each amount, then confirms.
 * Confirming is the only path that mutates inventory.
 */

import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Brand, Spacing } from '@/constants/theme';
import { displayQty } from '@/domain/matching';
import { planDeductions, type Deduction } from '@/domain/planner';
import { UNIT_LABELS } from '@/domain/categories';
import type { InventoryItem, Meal, MealPlanEntry, Unit } from '@/domain/types';
import { useTheme } from '@/hooks/use-theme';

export interface CookTarget {
  /** Plan entry id when cooking a planned meal — used for entry marking. */
  id?: string;
  meal: Meal;
  servings: number;
}

export function CookConfirm({
  target,
  inventory,
  onConfirm,
  onCancel,
}: {
  target: CookTarget;
  inventory: InventoryItem[];
  onConfirm: (deductions: Deduction[]) => void;
  onCancel: () => void;
}) {
  const theme = useTheme();
  const entry: MealPlanEntry = useMemo(
    () => ({
      id: target.id ?? '',
      day: 0,
      slot: 'dinner',
      meal: target.meal,
      servings: target.servings,
    }),
    [target],
  );
  const computed = useMemo(() => planDeductions(entry, inventory), [entry, inventory]);
  const [amounts, setAmounts] = useState<Map<string, number>>(
    () => new Map(computed.deductions.map((d) => [d.itemId, d.amount])),
  );

  const adjust = (d: Deduction, delta: number) => {
    const item = inventory.find((i) => i.id === d.itemId);
    const max = item?.quantity ?? d.amount;
    setAmounts((m) => {
      const next = new Map(m);
      next.set(d.itemId, Math.min(max, Math.max(0, (m.get(d.itemId) ?? d.amount) + delta)));
      return next;
    });
  };

  const finalDeductions = computed.deductions
    .map((d) => {
      const amount = amounts.get(d.itemId) ?? d.amount;
      const item = inventory.find((i) => i.id === d.itemId);
      return { ...d, amount, newQuantity: Math.max(0, (item?.quantity ?? 0) - amount) };
    })
    .filter((d) => d.amount > 0);

  return (
    <Card>
      <Text style={[styles.title, { color: theme.text }]}>Mark as cooked?</Text>
      <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
        These amounts will be deducted from your inventory. Adjust anything
        that doesn&apos;t match what you actually used.
      </Text>

      {computed.deductions.length === 0 ? (
        <Text style={[styles.noneText, { color: theme.textSecondary }]}>
          No matching inventory items — nothing will be deducted.
        </Text>
      ) : (
        computed.deductions.map((d) => {
          const item = inventory.find((i) => i.id === d.itemId);
          const amt = amounts.get(d.itemId) ?? d.amount;
          return (
            <View key={d.itemId} style={[styles.row, { borderTopColor: theme.border }]}>
              <View style={styles.rowText}>
                <Text style={[styles.rowName, { color: theme.text }]}>{d.itemName}</Text>
                <Text style={[styles.rowMeta, { color: theme.textSecondary }]}>
                  {displayQty(item?.quantity ?? 0)} → {displayQty(Math.max(0, (item?.quantity ?? 0) - amt))}{' '}
                  {UNIT_LABELS[item?.unit as Unit] ?? item?.unit}
                </Text>
              </View>
              <View style={styles.stepper}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Use less ${d.itemName}`}
                  style={styles.stepBtn}
                  onPress={() => adjust(d, -0.5)}>
                  <Ionicons name="remove" size={14} color={Brand.green700} />
                </Pressable>
                <Text style={[styles.stepVal, { color: theme.text }]}>
                  {displayQty(amt)}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Use more ${d.itemName}`}
                  style={styles.stepBtn}
                  onPress={() => adjust(d, 0.5)}>
                  <Ionicons name="add" size={14} color={Brand.green700} />
                </Pressable>
              </View>
            </View>
          );
        })
      )}

      {computed.skipped.length > 0 && (
        <Text style={[styles.noneText, { color: theme.textSecondary }]}>
          Not deducted: {computed.skipped.map((s) => s.name).join(', ')}
        </Text>
      )}

      <View style={styles.actions}>
        <Button title="Cancel" variant="ghost" compact onPress={onCancel} />
        <Button
          title="Confirm cooked"
          compact
          icon="checkmark-circle-outline"
          onPress={() => onConfirm(finalDeductions)}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 17, fontWeight: '700' },
  subtitle: { fontSize: 13, lineHeight: 18, marginTop: 4, marginBottom: Spacing.two },
  noneText: { fontSize: 13, marginTop: Spacing.two },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Spacing.two,
  },
  rowText: { flex: 1, gap: 1 },
  rowName: { fontSize: 14.5, fontWeight: '600' },
  rowMeta: { fontSize: 12.5 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Brand.green100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepVal: { fontSize: 13, fontWeight: '700', minWidth: 30, textAlign: 'center' },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.two,
    marginTop: Spacing.three,
  },
});
