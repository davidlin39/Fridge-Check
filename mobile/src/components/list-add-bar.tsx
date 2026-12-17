/**
 * Manual add bar for the shopping list: a text field with autocomplete
 * against everything the app knows (history, staples), plus dropdown
 * pickers for category, quantity, and unit. Picking a suggestion — or
 * typing a known name exactly — autofills the pickers; explicit choices
 * always win.
 */

import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { CategoryIcon } from '@/components/category-icon';
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  UNITS,
  UNIT_LABELS,
} from '@/domain/categories';
import {
  autocomplete,
  exactMatch,
  type ItemSuggestion,
} from '@/domain/autofill';
import { toDraft, type ListDraft } from '@/domain/shoppingList';
import type { Category, Unit } from '@/domain/types';
import { Brand, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Menu = 'category' | 'unit';

export function ListAddBar({
  catalog,
  onAdd,
}: {
  catalog: ItemSuggestion[];
  onAdd: (draft: ListDraft) => void;
}) {
  const theme = useTheme();
  const [draft, setDraft] = useState('');
  const [category, setCategory] = useState<Category>('other');
  const [unit, setUnit] = useState<Unit>('count');
  const [quantity, setQuantity] = useState(1);
  const [picked, setPicked] = useState({ category: false, unit: false, qty: false });
  const [openMenu, setOpenMenu] = useState<Menu | null>(null);

  const hasDraft = draft.trim().length > 0;
  const suggestions = useMemo(
    () => (hasDraft ? autocomplete(catalog, draft) : []),
    [catalog, draft, hasDraft],
  );
  const known = useMemo(
    () => (hasDraft ? exactMatch(catalog, draft) : undefined),
    [catalog, draft, hasDraft],
  );

  // Effective values: explicit picks win, otherwise a known-name match
  // autofills so "Eggs" lands as Dairy without the user touching a picker.
  const effCategory = picked.category ? category : known?.category ?? category;
  const effUnit = picked.unit ? unit : known?.unit ?? unit;
  const effQty = picked.qty ? quantity : known?.quantity ?? quantity;

  const reset = () => {
    setDraft('');
    setCategory('other');
    setUnit('count');
    setQuantity(1);
    setPicked({ category: false, unit: false, qty: false });
    setOpenMenu(null);
  };

  const submit = () => {
    const name = draft.trim();
    if (!name) return;
    onAdd(toDraft(name, effCategory, effQty, effUnit, 'manual', 'Added by you'));
    reset();
  };

  const applySuggestion = (s: ItemSuggestion) => {
    setDraft(s.name);
    setCategory(s.category);
    setUnit(s.unit);
    setQuantity(s.quantity);
    setPicked({ category: true, unit: true, qty: true });
    setOpenMenu(null);
  };

  const toggleMenu = (m: Menu) => setOpenMenu((cur) => (cur === m ? null : m));

  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.addRow,
          { backgroundColor: theme.card, borderColor: theme.border },
        ]}>
        <Ionicons name="add-circle-outline" size={18} color={theme.textSecondary} />
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="Add an item…"
          placeholderTextColor={theme.textSecondary}
          returnKeyType="done"
          onSubmitEditing={submit}
          style={[styles.addInput, { color: theme.text }]}
        />
        {hasDraft && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add item"
            onPress={submit}
            style={styles.addGo}>
            <Ionicons name="arrow-up" size={15} color="#FFFFFF" />
          </Pressable>
        )}
      </View>

      {hasDraft && suggestions.length > 0 && (
        <View
          style={[
            styles.suggestCard,
            { backgroundColor: theme.card, borderColor: theme.border },
          ]}>
          {suggestions.map((s, i) => (
            <Pressable
              key={s.key}
              accessibilityRole="button"
              accessibilityLabel={`Fill in ${s.name}`}
              onPress={() => applySuggestion(s)}
              style={[
                styles.suggestRow,
                i > 0 && {
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: theme.border,
                },
              ]}>
              <CategoryIcon category={s.category} size={28} />
              <View style={styles.suggestText}>
                <Text style={[styles.suggestName, { color: theme.text }]}>{s.name}</Text>
                <Text style={[styles.suggestMeta, { color: theme.textSecondary }]}>
                  {CATEGORY_META[s.category].label} · {s.quantity} {UNIT_LABELS[s.unit]}
                </Text>
              </View>
              <Ionicons name="arrow-up-outline" size={16} color={theme.textSecondary} />
            </Pressable>
          ))}
        </View>
      )}

      {hasDraft && (
        <View style={styles.controls}>
          <View style={styles.controlRow}>
            <DropdownButton
              label={CATEGORY_META[effCategory].label}
              open={openMenu === 'category'}
              onPress={() => toggleMenu('category')}
              accessibilityLabel="Choose category"
            />
            <View style={styles.qtyGroup}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Decrease quantity"
                onPress={() => {
                  setQuantity((q) => Math.max(1, q - 1));
                  setPicked((p) => ({ ...p, qty: true }));
                }}
                style={styles.stepBtn}>
                <Ionicons name="remove" size={14} color={Brand.green700} />
              </Pressable>
              <Text style={[styles.qty, { color: theme.text }]}>{effQty}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Increase quantity"
                onPress={() => {
                  setQuantity((q) => q + 1);
                  setPicked((p) => ({ ...p, qty: true }));
                }}
                style={styles.stepBtn}>
                <Ionicons name="add" size={14} color={Brand.green700} />
              </Pressable>
            </View>
            <DropdownButton
              label={UNIT_LABELS[effUnit]}
              open={openMenu === 'unit'}
              onPress={() => toggleMenu('unit')}
              accessibilityLabel="Choose unit"
            />
          </View>

          {openMenu === 'category' && (
            <View style={styles.options}>
              {CATEGORY_ORDER.map((c) => (
                <OptionChip
                  key={c}
                  label={CATEGORY_META[c].label}
                  active={c === effCategory}
                  onPress={() => {
                    setCategory(c);
                    setPicked((p) => ({ ...p, category: true }));
                    setOpenMenu(null);
                  }}
                />
              ))}
            </View>
          )}
          {openMenu === 'unit' && (
            <View style={styles.options}>
              {UNITS.map((u) => (
                <OptionChip
                  key={u}
                  label={UNIT_LABELS[u]}
                  active={u === effUnit}
                  onPress={() => {
                    setUnit(u);
                    setPicked((p) => ({ ...p, unit: true }));
                    setOpenMenu(null);
                  }}
                />
              ))}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

function DropdownButton({
  label,
  open,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  open: boolean;
  onPress: () => void;
  accessibilityLabel: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ expanded: open }}
      onPress={onPress}
      style={[
        styles.pill,
        { backgroundColor: theme.card, borderColor: open ? Brand.green700 : theme.border },
      ]}>
      <Text
        numberOfLines={1}
        style={[styles.pillText, { color: open ? Brand.green700 : theme.text }]}>
        {label}
      </Text>
      <Ionicons
        name={open ? 'chevron-up' : 'chevron-down'}
        size={12}
        color={open ? Brand.green700 : theme.textSecondary}
      />
    </Pressable>
  );
}

function OptionChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.optionChip, active && styles.optionChipActive]}>
      <Text style={[styles.optionText, active && styles.optionTextActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: Spacing.two,
  },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingLeft: Spacing.three,
    paddingRight: 6,
    paddingVertical: 6,
  },
  addInput: {
    flex: 1,
    fontSize: 16,
    paddingVertical: 8,
  },
  addGo: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Brand.green900,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestCard: {
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  suggestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.two + 4,
    paddingVertical: Spacing.two,
  },
  suggestText: {
    flex: 1,
    gap: 1,
  },
  suggestName: {
    fontSize: 14,
    fontWeight: '600',
  },
  suggestMeta: {
    fontSize: 12,
  },
  controls: {
    gap: Spacing.two,
  },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
    borderRadius: Radius.pill,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  pillText: {
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
  },
  qtyGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: Brand.green100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qty: {
    fontSize: 14,
    fontWeight: '700',
    minWidth: 22,
    textAlign: 'center',
  },
  options: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
    paddingHorizontal: Spacing.one,
  },
  optionChip: {
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: '#D8DBD2',
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  optionChipActive: {
    backgroundColor: Brand.green700,
    borderColor: Brand.green700,
  },
  optionText: {
    fontSize: 13,
    fontWeight: '600',
    color: Brand.green700,
  },
  optionTextActive: {
    color: '#FFFFFF',
  },
});
