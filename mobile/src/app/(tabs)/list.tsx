import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';

import { CategoryIcon } from '@/components/category-icon';
import { Screen } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { CATEGORY_META, UNIT_LABELS } from '@/domain/categories';
import { restockSuggestions } from '@/domain/inventory';
import { groupByCategory, namesOnList, toDraft } from '@/domain/shoppingList';
import type { Category, ShoppingListItem, ShoppingSource } from '@/domain/types';
import { Brand, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAppStore } from '@/store/AppContext';

const SOURCE_LABEL: Record<ShoppingSource, string> = {
  restock: 'Restock',
  meal: 'Meal',
  manual: 'Added by you',
};

const LABELS = Object.fromEntries(
  Object.entries(CATEGORY_META).map(([k, v]) => [k, v.label]),
) as Record<Category, string>;

export default function ListScreen() {
  const theme = useTheme();
  const {
    state,
    addListItem,
    toggleChecked,
    adjustListQuantity,
    removeListItem,
    clearPurchased,
  } = useAppStore();

  const [draft, setDraft] = useState('');
  const [done, setDone] = useState(false);

  const sections = useMemo(
    () => groupByCategory(state.shoppingList, LABELS),
    [state.shoppingList],
  );
  const onList = useMemo(() => namesOnList(state.shoppingList), [state.shoppingList]);
  const quickAdds = useMemo(
    () => restockSuggestions(state.inventory).filter((s) => !onList.has(s.name.toLowerCase())).slice(0, 4),
    [state.inventory, onList],
  );

  const total = state.shoppingList.length;
  const checked = state.shoppingList.filter((it) => it.checked).length;
  const progress = total === 0 ? 0 : checked / total;

  const addManual = () => {
    const name = draft.trim();
    if (!name) return;
    addListItem(toDraft(name, 'other', 1, 'count', 'manual', 'Added by you'));
    setDraft('');
  };

  const markPurchased = () => {
    clearPurchased();
    setDone(true);
    setTimeout(() => setDone(false), 2500);
  };

  return (
    <Screen
      header={
        <View style={styles.header}>
          <Text style={[styles.title, { color: theme.text }]}>Shopping List</Text>
          <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
            {total === 0
              ? 'Nothing to buy right now.'
              : `${total - checked} to get · ${checked} in the cart`}
          </Text>
          {total > 0 && (
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
            </View>
          )}
        </View>
      }>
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
          onSubmitEditing={addManual}
          style={[styles.addInput, { color: theme.text }]}
        />
        {draft.trim().length > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add item"
            onPress={addManual}
            style={styles.addGo}>
            <Ionicons name="arrow-up" size={15} color="#FFFFFF" />
          </Pressable>
        )}
      </View>

      {quickAdds.length > 0 && (
        <View style={styles.quickWrap}>
          <Text style={[styles.quickLabel, { color: theme.textSecondary }]}>
            RUNNING LOW
          </Text>
          <View style={styles.chips}>
            {quickAdds.map((s) => (
              <Pressable
                key={s.name}
                accessibilityRole="button"
                onPress={() =>
                  addListItem(
                    toDraft(
                      s.name,
                      s.category,
                      s.quantity,
                      s.unit,
                      'restock',
                      s.reason === 'out' ? 'Out of stock' : 'Running low',
                    ),
                  )
                }
                style={styles.chip}>
                <Ionicons name="add" size={13} color={Brand.green700} />
                <Text style={styles.chipText}>{s.name}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}

      {done && (
        <Card style={styles.doneCard}>
          <Ionicons name="checkmark-circle" size={18} color={Brand.green700} />
          <Text style={[styles.doneText, { color: theme.text }]}>
            Moved into your fridge — nice shopping.
          </Text>
        </Card>
      )}

      {total === 0 ? (
        <Card style={styles.empty}>
          <Ionicons name="cart-outline" size={36} color={theme.textSecondary} />
          <Text style={[styles.emptyTitle, { color: theme.text }]}>Your list is empty</Text>
          <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
            Add items above, restock low staples, or plan a meal.
          </Text>
        </Card>
      ) : (
        sections.map((section) => (
          <View key={section.category}>
            <Text style={[styles.catLabel, { color: theme.textSecondary }]}>
              {section.label.toUpperCase()}
            </Text>
            <Card style={styles.sectionCard}>
              {section.items.map((item, idx) => (
                <ListRow
                  key={item.id}
                  item={item}
                  divider={idx > 0}
                  onToggle={() => toggleChecked(item.id)}
                  onRemove={() => removeListItem(item.id)}
                  onAdjust={(d) => adjustListQuantity(item.id, d)}
                />
              ))}
            </Card>
          </View>
        ))
      )}

      {checked > 0 && (
        <Button
          title={`Mark ${checked} purchased & move to fridge`}
          icon="basket-outline"
          onPress={markPurchased}
        />
      )}
    </Screen>
  );
}

function ListRow({
  item,
  divider,
  onToggle,
  onRemove,
  onAdjust,
}: {
  item: ShoppingListItem;
  divider: boolean;
  onToggle: () => void;
  onRemove: () => void;
  onAdjust: (delta: number) => void;
}) {
  const theme = useTheme();
  const reason = item.reason ?? SOURCE_LABEL[item.source];

  return (
    <ReanimatedSwipeable
      friction={2}
      rightThreshold={40}
      renderRightActions={() => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${item.name}`}
          onPress={onRemove}
          style={styles.swipeDelete}>
          <Ionicons name="trash-outline" size={20} color="#FFFFFF" />
        </Pressable>
      )}>
      <View
        style={[
          styles.row,
          { backgroundColor: theme.card },
          divider && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
        ]}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: item.checked }}
          accessibilityLabel={`Mark ${item.name}`}
          onPress={onToggle}
          style={[styles.check, item.checked && styles.checkActive]}
          hitSlop={4}>
          {item.checked && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
        </Pressable>
        <CategoryIcon category={item.category} size={36} />
        <View style={styles.rowText}>
          <Text
            style={[
              styles.itemName,
              { color: theme.text },
              item.checked && styles.itemDone,
            ]}>
            {item.name}
          </Text>
          <Text style={[styles.itemReason, { color: theme.textSecondary }]}>{reason}</Text>
        </View>
        <View style={styles.qtyGroup}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Decrease ${item.name}`}
            onPress={() => onAdjust(-1)}
            style={styles.stepBtn}>
            <Ionicons name="remove" size={14} color={Brand.green700} />
          </Pressable>
          <Text style={[styles.qty, { color: theme.text }]}>
            {item.quantity} {UNIT_LABELS[item.unit]}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Increase ${item.name}`}
            onPress={() => onAdjust(1)}
            style={styles.stepBtn}>
            <Ionicons name="add" size={14} color={Brand.green700} />
          </Pressable>
        </View>
      </View>
    </ReanimatedSwipeable>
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
  progressTrack: {
    height: 5,
    borderRadius: 3,
    backgroundColor: '#E4EAE2',
    overflow: 'hidden',
    marginTop: Spacing.two,
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: Brand.green500,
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
  quickWrap: {
    gap: Spacing.two,
  },
  quickLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    paddingHorizontal: Spacing.one,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: '#D8DFD8',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  chipText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Brand.green700,
  },
  doneCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    backgroundColor: Brand.green100,
    paddingVertical: Spacing.two + 2,
  },
  doneText: {
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
  },
  empty: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.five,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  emptySub: {
    fontSize: 14,
    textAlign: 'center',
  },
  catLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    paddingHorizontal: Spacing.one,
    marginBottom: Spacing.two,
    marginTop: Spacing.one,
  },
  sectionCard: {
    padding: 0,
    overflow: 'hidden',
    marginBottom: Spacing.two,
  },
  swipeDelete: {
    backgroundColor: Brand.red,
    alignItems: 'center',
    justifyContent: 'center',
    width: 72,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
  },
  check: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: '#C8CBC4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkActive: {
    backgroundColor: Brand.green700,
    borderColor: Brand.green700,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  itemName: {
    fontSize: 15,
    fontWeight: '600',
  },
  itemDone: {
    textDecorationLine: 'line-through',
    opacity: 0.5,
  },
  itemReason: {
    fontSize: 12.5,
  },
  qtyGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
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
    fontSize: 13,
    fontWeight: '700',
    minWidth: 40,
    textAlign: 'center',
  },
});
