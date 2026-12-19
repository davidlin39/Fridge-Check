import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';

import { FoodThumb } from '@/components/food-thumb';
import { ItemEditorModal } from '@/components/item-editor-modal';
import { Screen } from '@/components/screen';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { knownItems } from '@/domain/autofill';
import { CATEGORY_META, CATEGORY_ORDER } from '@/domain/categories';
import { daysUntilExpiry, normalizeName, stockStatus } from '@/domain/inventory';
import type {
  Category,
  InventoryItem,
  StockStatus,
  StorageLocation,
} from '@/domain/types';
import { Brand, Radius, Spacing } from '@/constants/theme';
import { confirmDialog } from '@/lib/dialogs';
import { useTheme } from '@/hooks/use-theme';
import { useAppStore } from '@/store/AppContext';

const LOCATION_SECTIONS: { key: StorageLocation; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'fridge', label: 'Fridge', icon: 'cube-outline' },
  { key: 'freezer', label: 'Freezer', icon: 'snow-outline' },
  { key: 'pantry', label: 'Pantry', icon: 'file-tray-stacked-outline' },
];

const STATUS_META: Record<StockStatus, { label: string; tone: BadgeTone }> = {
  'in-stock': { label: 'In stock', tone: 'green' },
  low: { label: 'Low', tone: 'amber' },
  out: { label: 'Out', tone: 'red' },
};

function expiryBadge(daysLeft: number | null): { label: string; tone: BadgeTone } | null {
  if (daysLeft === null) return null;
  if (daysLeft < 0) return { label: 'Expired', tone: 'red' };
  if (daysLeft === 0) return { label: 'Today', tone: 'red' };
  if (daysLeft === 1) return { label: '1d', tone: 'amber' };
  if (daysLeft <= 4) return { label: `${daysLeft}d`, tone: 'amber' };
  return { label: `${daysLeft}d`, tone: 'neutral' };
}

export default function FridgeScreen() {
  const theme = useTheme();
  const { state, addItem, updateItem, removeItem, adjustItemQuantity, discardItem } = useAppStore();
  const [query, setQuery] = useState('');
  const [selectedCategories, setSelectedCategories] = useState<Set<Category>>(() => new Set());
  const [editorOpen, setEditorOpen] = useState(false);

  const toggleCategory = (c: Category) => {
    setSelectedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(c)) next.delete(c);
      else next.add(c);
      return next;
    });
  };
  const [editing, setEditing] = useState<InventoryItem | undefined>(undefined);

  const catalog = useMemo(
    () =>
      knownItems({
        inventory: state.inventory,
        purchases: state.purchases,
        scans: state.scans,
        savedRecipes: state.savedRecipes,
        preferences: state.preferences,
      }),
    [state.inventory, state.purchases, state.scans, state.savedRecipes, state.preferences],
  );

  const filtered = useMemo(() => {
    const q = normalizeName(query);
    return state.inventory.filter(
      (it) =>
        (selectedCategories.size === 0 || selectedCategories.has(it.category)) &&
        (q === '' || normalizeName(it.name).includes(q)),
    );
  }, [state.inventory, query, selectedCategories]);

  const sections = LOCATION_SECTIONS.map((loc) => ({
    ...loc,
    items: filtered.filter((it) => it.location === loc.key),
  })).filter((s) => s.items.length > 0);

  const confirmDelete = (item: InventoryItem) => {
    if (Platform.OS === 'web') {
      void confirmDialog('Remove item', `Delete ${item.name} from your inventory?`, {
        confirmLabel: 'Delete',
        destructive: true,
      }).then((ok) => {
        if (ok) removeItem(item.id);
      });
      return;
    }
    Alert.alert('Remove item', `Delete ${item.name} from your inventory?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Discard (wasted)',
        onPress: () => discardItem(item.id),
      },
      { text: 'Delete', style: 'destructive', onPress: () => removeItem(item.id) },
    ]);
  };

  return (
    <Screen
      header={
        <View style={styles.header}>
          <View style={styles.headerRow}>
            <View style={styles.headerText}>
              <Text style={[styles.title, { color: theme.text }]}>My Fridge</Text>
              <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                {selectedCategories.size > 0
                  ? `${filtered.length} of ${state.inventory.length} items · ${selectedCategories.size} categories`
                  : `${state.inventory.length} items tracked`}
              </Text>
            </View>
            <Button
              title="Add"
              icon="add"
              compact
              onPress={() => {
                setEditing(undefined);
                setEditorOpen(true);
              }}
            />
          </View>

          <View
            style={[
              styles.searchBox,
              { backgroundColor: theme.card, borderColor: theme.border },
            ]}>
            <Ionicons name="search" size={17} color={theme.textSecondary} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search ingredients…"
              placeholderTextColor={theme.textSecondary}
              returnKeyType="search"
              style={[styles.searchInput, { color: theme.text }]}
            />
            {query.length > 0 && (
              <Pressable accessibilityRole="button" onPress={() => setQuery('')} hitSlop={8}>
                <Ionicons name="close-circle" size={17} color={theme.textSecondary} />
              </Pressable>
            )}
          </View>

          <View style={styles.catRow}>
            <CatChip
              label="All"
              active={selectedCategories.size === 0}
              onPress={() => setSelectedCategories(new Set())}
            />
            {CATEGORY_ORDER.map((c) => (
              <CatChip
                key={c}
                label={CATEGORY_META[c].label}
                active={selectedCategories.has(c)}
                onPress={() => toggleCategory(c)}
              />
            ))}
          </View>
        </View>
      }>
      {sections.length === 0 && (
        <Card style={styles.empty}>
          <Ionicons name="cube-outline" size={36} color={theme.textSecondary} />
          <Text style={[styles.emptyTitle, { color: theme.text }]}>
            {query || selectedCategories.size > 0 ? 'No matches' : 'Nothing here yet'}
          </Text>
          <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
            {query || selectedCategories.size > 0
              ? 'Try a different search or category selection.'
              : 'Add items manually or scan your fridge to get started.'}
          </Text>
        </Card>
      )}

      {sections.map((section) => (
        <View key={section.key}>
          <View style={styles.locHeader}>
            <Ionicons name={section.icon} size={15} color={theme.textSecondary} />
            <Text style={[styles.locTitle, { color: theme.textSecondary }]}>
              {section.label.toUpperCase()}
            </Text>
            <Text style={[styles.locCount, { color: theme.textSecondary }]}>
              {section.items.length}
            </Text>
          </View>
          <Card style={styles.sectionCard}>
            {section.items.map((item, idx) => (
              <ItemRow
                key={item.id}
                item={item}
                divider={idx > 0}
                onEdit={() => {
                  setEditing(item);
                  setEditorOpen(true);
                }}
                onDelete={() => confirmDelete(item)}
                onAdjust={(d) => adjustItemQuantity(item.id, d)}
                onToggleStaple={() => updateItem(item.id, { staple: !item.staple })}
              />
            ))}
          </Card>
        </View>
      ))}

      <ItemEditorModal
        visible={editorOpen}
        item={editing}
        catalog={catalog}
        onClose={() => setEditorOpen(false)}
        onSubmit={(draft) => {
          if (editing) {
            updateItem(editing.id, draft);
          } else {
            addItem(draft);
          }
        }}
      />
    </Screen>
  );
}

function ItemRow({
  item,
  divider,
  onEdit,
  onDelete,
  onAdjust,
  onToggleStaple,
}: {
  item: InventoryItem;
  divider: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onAdjust: (delta: number) => void;
  onToggleStaple: () => void;
}) {
  const theme = useTheme();
  const status = STATUS_META[stockStatus(item)];
  const expiry = expiryBadge(daysUntilExpiry(item));

  return (
    <ReanimatedSwipeable
      friction={2}
      rightThreshold={40}
      renderRightActions={() => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Delete ${item.name}`}
          onPress={onDelete}
          style={styles.swipeDelete}>
          <Ionicons name="trash-outline" size={20} color="#FFFFFF" />
          <Text style={styles.swipeDeleteText}>Delete</Text>
        </Pressable>
      )}>
      <Pressable
        accessibilityRole="button"
        onPress={onEdit}
        style={[
          styles.row,
          { backgroundColor: theme.card },
          divider && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
        ]}>
        <FoodThumb name={item.name} category={item.category} size={44} />
        <View style={styles.rowText}>
          <View style={styles.nameRow}>
            <Text style={[styles.itemName, { color: theme.text }]} numberOfLines={1}>
              {item.name}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={item.staple ? 'Unmark staple' : 'Mark as staple'}
              onPress={onToggleStaple}
              hitSlop={6}>
              <Ionicons
                name={item.staple ? 'star' : 'star-outline'}
                size={14}
                color={item.staple ? Brand.amber : theme.textSecondary}
              />
            </Pressable>
          </View>
          <View style={styles.metaRow}>
            <Text style={[styles.itemMeta, { color: theme.textSecondary }]}>
              {item.quantity}
            </Text>
            <Badge label={status.label} tone={status.tone} />
            {expiry && (
              <View style={styles.expiryBadge}>
                <Ionicons name="time-outline" size={11} color={expiry.tone === 'neutral' ? theme.textSecondary : expiry.tone === 'red' ? Brand.red : Brand.amber} />
                <Text
                  style={[
                    styles.expiryText,
                    { color: expiry.tone === 'neutral' ? theme.textSecondary : expiry.tone === 'red' ? Brand.red : Brand.amber },
                  ]}>
                  {expiry.label}
                </Text>
              </View>
            )}
          </View>
        </View>
        <View style={styles.steppers}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Decrease ${item.name}`}
            onPress={() => onAdjust(-1)}
            style={styles.stepBtn}>
            <Ionicons name="remove" size={15} color={Brand.green700} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Increase ${item.name}`}
            onPress={() => onAdjust(1)}
            style={styles.stepBtn}>
            <Ionicons name="add" size={15} color={Brand.green700} />
          </Pressable>
        </View>
      </Pressable>
    </ReanimatedSwipeable>
  );
}

function CatChip({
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
      style={[styles.catChip, active && styles.catChipActive]}>
      <Text style={[styles.catChipText, active && styles.catChipTextActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
    gap: Spacing.two + 4,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerText: {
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
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.two + 4,
    paddingVertical: 4,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    paddingVertical: 8,
  },
  catRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  catChip: {
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: '#D8DFD8',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  catChipActive: {
    backgroundColor: Brand.green900,
    borderColor: Brand.green900,
  },
  catChipText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Brand.green700,
  },
  catChipTextActive: {
    color: '#FFFFFF',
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
  locHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.one,
    marginTop: Spacing.one,
    marginBottom: Spacing.two,
  },
  locTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  locCount: {
    fontSize: 12,
    fontWeight: '600',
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
    width: 86,
    gap: 2,
  },
  swipeDeleteText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
  },
  rowText: {
    flex: 1,
    gap: 4,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  itemName: {
    fontSize: 15,
    fontWeight: '600',
    flexShrink: 1,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  itemMeta: {
    fontSize: 13,
  },
  expiryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  expiryText: {
    fontSize: 12,
    fontWeight: '600',
  },
  steppers: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  stepBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.green100,
  },
});
