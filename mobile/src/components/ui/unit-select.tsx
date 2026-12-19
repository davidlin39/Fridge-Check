import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Brand, Radius, Spacing } from '@/constants/theme';
import { UNITS, UNIT_LABELS } from '@/domain/categories';
import type { Unit } from '@/domain/types';
import { useTheme } from '@/hooks/use-theme';

const UNIT_DESCRIPTIONS: Partial<Record<Unit, string>> = {
  count: 'pieces / items',
  g: 'grams',
  kg: 'kilograms',
  oz: 'ounces',
  lb: 'pounds',
  ml: 'milliliters',
  l: 'liters',
  tbsp: 'tablespoon',
  tsp: 'teaspoon',
};

export interface UnitSelectProps {
  value: Unit;
  onChange: (unit: Unit) => void;
  /** Subtle badge when the current unit was auto-inferred from the item name. */
  inferred?: boolean;
}

export function UnitSelect({ value, onChange, inferred }: UnitSelectProps) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);

  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Choose unit, currently ${UNIT_LABELS[value]}`}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((o) => !o)}
        style={[
          styles.trigger,
          {
            backgroundColor: theme.background,
            borderColor: open ? Brand.green700 : theme.border,
          },
        ]}>
        <View style={styles.triggerLeft}>
          <Text style={[styles.triggerText, { color: theme.text }]} numberOfLines={1}>
            {UNIT_LABELS[value]}
          </Text>
          {inferred && (
            <View style={styles.autoBadge}>
              <Text style={styles.autoText}>Auto</Text>
            </View>
          )}
        </View>
        <Ionicons
          name={open ? 'chevron-up' : 'chevron-down'}
          size={16}
          color={open ? Brand.green700 : theme.textSecondary}
        />
      </Pressable>

      {open && (
        <UnitDropdownMenu
          value={value}
          onSelect={(u) => {
            onChange(u);
            setOpen(false);
          }}
        />
      )}
    </View>
  );
}

export function UnitDropdownMenu({
  value,
  onSelect,
}: {
  value: Unit;
  onSelect: (unit: Unit) => void;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.menu,
        { backgroundColor: theme.card, borderColor: theme.border },
      ]}>
      <ScrollView
        nestedScrollEnabled
        showsVerticalScrollIndicator
        style={styles.menuScroll}>
        {UNITS.map((u, idx) => {
          const active = u === value;
          const desc = UNIT_DESCRIPTIONS[u];
          return (
            <Pressable
              key={u}
              accessibilityRole="menuitem"
              accessibilityState={{ selected: active }}
              onPress={() => onSelect(u)}
              style={({ pressed }) => [
                styles.option,
                idx > 0 && {
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: theme.border,
                },
                active && { backgroundColor: Brand.green100 },
                pressed && !active && { opacity: 0.7 },
              ]}>
              <View style={styles.optionLeft}>
                <Text
                  style={[
                    styles.optionLabel,
                    { color: active ? Brand.green900 : theme.text },
                    active && styles.optionLabelActive,
                  ]}>
                  {UNIT_LABELS[u]}
                </Text>
                {desc && (
                  <Text
                    style={[
                      styles.optionDesc,
                      { color: active ? Brand.green700 : theme.textSecondary },
                    ]}>
                    {desc}
                  </Text>
                )}
              </View>
              {active && <Ionicons name="checkmark" size={16} color={Brand.green700} />}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: Spacing.one,
  },
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.three,
    paddingVertical: 11,
    minHeight: 44,
    gap: Spacing.two,
  },
  triggerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    flexShrink: 1,
  },
  triggerText: {
    fontSize: 15,
    fontWeight: '600',
  },
  autoBadge: {
    backgroundColor: Brand.green100,
    borderRadius: Radius.pill,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  autoText: {
    fontSize: 10,
    fontWeight: '700',
    color: Brand.green700,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  menu: {
    borderWidth: 1,
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  menuScroll: {
    maxHeight: 210,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingVertical: 10,
  },
  optionLeft: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Spacing.two,
  },
  optionLabel: {
    fontSize: 14,
    fontWeight: '500',
  },
  optionLabelActive: {
    fontWeight: '700',
  },
  optionDesc: {
    fontSize: 12,
  },
});
