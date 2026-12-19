import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Button } from '@/components/ui/button';
import { UnitSelect } from '@/components/ui/unit-select';
import { inferItemDefaults, type ItemSuggestion } from '@/domain/autofill';
import { CATEGORY_META, CATEGORY_ORDER, defaultLocationFor } from '@/domain/categories';
import type { InventoryDraft } from '@/domain/inventory';
import type { Category, InventoryItem, StorageLocation, Unit } from '@/domain/types';
import { Brand, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const LOCATIONS: { key: StorageLocation; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'fridge', label: 'Fridge', icon: 'cube-outline' },
  { key: 'freezer', label: 'Freezer', icon: 'snow-outline' },
  { key: 'pantry', label: 'Pantry', icon: 'file-tray-stacked-outline' },
];

export interface ItemEditorModalProps {
  visible: boolean;
  /** When set, edits that item; when undefined, creates a new one. */
  item?: InventoryItem;
  /** Known-item catalog used to auto-infer category and unit when adding a new item. */
  catalog?: ItemSuggestion[];
  onClose: () => void;
  onSubmit: (draft: InventoryDraft) => void;
}

export function ItemEditorModal({
  visible,
  item,
  catalog,
  onClose,
  onSubmit,
}: ItemEditorModalProps) {
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      {visible && (
        <EditorForm
          key={item?.id ?? 'new'}
          item={item}
          catalog={catalog}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      )}
    </Modal>
  );
}

function EditorForm({ item, catalog, onClose, onSubmit }: Omit<ItemEditorModalProps, 'visible'>) {
  const theme = useTheme();
  const [name, setName] = useState(item?.name ?? '');
  const [category, setCategory] = useState<Category>(item?.category ?? 'produce');
  const [location, setLocation] = useState<StorageLocation>(item?.location ?? 'fridge');
  const [quantity, setQuantity] = useState(item?.quantity ?? 1);
  const [unit, setUnit] = useState<Unit>(item?.unit ?? 'count');
  const [picked, setPicked] = useState({
    category: Boolean(item),
    location: Boolean(item),
    unit: Boolean(item),
    qty: Boolean(item),
  });
  const [staple, setStaple] = useState(item?.staple ?? false);
  const [expiresIn, setExpiresIn] = useState<number | null>(() => {
    if (!item?.expiresAt) return null;
    return Math.max(0, Math.ceil((new Date(item.expiresAt).getTime() - Date.now()) / 86_400_000));
  });

  const inferred = useMemo(
    () => (!item ? inferItemDefaults(name, catalog) : null),
    [item, name, catalog],
  );

  const effCategory = picked.category ? category : inferred?.category ?? category;
  const effLocation = picked.location
    ? location
    : inferred
      ? defaultLocationFor(inferred.category)
      : location;
  const effUnit = picked.unit ? unit : inferred?.unit ?? unit;
  const effQuantity = picked.qty ? quantity : inferred?.quantity ?? quantity;

  const autoCategory = !item && !picked.category && inferred !== null;
  const autoUnit = !item && !picked.unit && inferred !== null;

  const valid = name.trim().length > 0;

  const submit = () => {
    if (!valid) return;
    onSubmit({
      name: name.trim(),
      category: effCategory,
      location: effLocation,
      quantity: effQuantity,
      unit: effUnit,
      lowAt: item?.lowAt ?? 1,
      staple,
      expiresAt:
        expiresIn === null
          ? undefined
          : new Date(Date.now() + expiresIn * 86_400_000).toISOString(),
    });
    onClose();
  };

  return (
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={[styles.sheet, { backgroundColor: theme.card }]}>
          <View style={styles.grabber} />
          <Text style={[styles.title, { color: theme.text }]}>
            {item ? 'Edit item' : 'Add item'}
          </Text>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.form}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Name</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="e.g. Oat Milk, Pad Thai, Eggs"
              placeholderTextColor={theme.textSecondary}
              autoFocus={!item}
              style={[
                styles.input,
                { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
              ]}
            />

            <View style={styles.labelRow}>
              <Text style={[styles.labelText, { color: theme.textSecondary }]}>Category</Text>
              {autoCategory && (
                <View style={styles.autoBadge}>
                  <Text style={styles.autoBadgeText}>Auto</Text>
                </View>
              )}
            </View>
            <View style={styles.chips}>
              {CATEGORY_ORDER.map((c) => (
                <Chip
                  key={c}
                  label={CATEGORY_META[c].label}
                  active={effCategory === c}
                  onPress={() => {
                    setCategory(c);
                    setPicked((p) => ({ ...p, category: true }));
                  }}
                />
              ))}
            </View>

            <Text style={[styles.label, { color: theme.textSecondary }]}>Location</Text>
            <View style={styles.chips}>
              {LOCATIONS.map((l) => (
                <Chip
                  key={l.key}
                  label={l.label}
                  icon={l.icon}
                  active={effLocation === l.key}
                  onPress={() => {
                    setLocation(l.key);
                    setPicked((p) => ({ ...p, location: true }));
                  }}
                />
              ))}
            </View>

            <Text style={[styles.label, { color: theme.textSecondary }]}>Quantity</Text>
            <View style={styles.qtyRow}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setQuantity(Math.max(0, effQuantity - 1));
                  setPicked((p) => ({ ...p, qty: true }));
                }}
                style={styles.stepper}>
                <Ionicons name="remove" size={20} color={Brand.green900} />
              </Pressable>
              <Text style={[styles.qtyValue, { color: theme.text }]}>{effQuantity}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setQuantity(effQuantity + 1);
                  setPicked((p) => ({ ...p, qty: true }));
                }}
                style={styles.stepper}>
                <Ionicons name="add" size={20} color={Brand.green900} />
              </Pressable>
            </View>

            <Text style={[styles.label, { color: theme.textSecondary }]}>Unit</Text>
            <UnitSelect
              value={effUnit}
              inferred={autoUnit}
              onChange={(u) => {
                setUnit(u);
                setPicked((p) => ({ ...p, unit: true }));
              }}
            />

            <Text style={[styles.label, { color: theme.textSecondary }]}>Expires in</Text>
            <View style={styles.chips}>
              {[null, 1, 3, 7, 14, 30].map((d) => (
                <Chip
                  key={String(d)}
                  label={d === null ? 'None' : `${d}d`}
                  active={expiresIn === d}
                  onPress={() => setExpiresIn(d)}
                />
              ))}
            </View>

            <View style={styles.switchRow}>
              <View style={styles.switchText}>
                <Text style={[styles.switchTitle, { color: theme.text }]}>Always stocked</Text>
                <Text style={[styles.switchHint, { color: theme.textSecondary }]}>
                  Suggest restocking when it runs low
                </Text>
              </View>
              <Switch
                value={staple}
                onValueChange={setStaple}
                trackColor={{ false: theme.backgroundElement, true: Brand.green500 }}
                thumbColor="#FFFFFF"
              />
            </View>
          </ScrollView>

          <View style={styles.actions}>
            <Button title="Cancel" variant="ghost" onPress={onClose} style={styles.actionBtn} />
            <Button
              title={item ? 'Save changes' : 'Add to fridge'}
              onPress={submit}
              disabled={!valid}
              style={styles.actionBtn}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
  );
}

function Chip({
  label,
  icon,
  active,
  onPress,
}: {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={[styles.chip, active && styles.chipActive]}>
      {icon && (
        <Ionicons name={icon} size={14} color={active ? '#FFFFFF' : Brand.green700} />
      )}
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(16, 21, 18, 0.45)',
  },
  sheet: {
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.four,
    maxHeight: '88%',
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#C8CBC4',
    marginBottom: Spacing.three,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    marginBottom: Spacing.two,
  },
  form: {
    gap: Spacing.one,
    paddingBottom: Spacing.two,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginTop: Spacing.two,
    marginBottom: Spacing.one,
  },
  autoBadge: {
    backgroundColor: Brand.green100,
    borderRadius: Radius.pill,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  autoBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: Brand.green700,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  labelText: {
    fontSize: 13,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: Spacing.two,
    marginBottom: Spacing.one,
  },
  input: {
    borderWidth: 1,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    fontSize: 16,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: '#D8DBD2',
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: 'transparent',
  },
  chipActive: {
    backgroundColor: Brand.green700,
    borderColor: Brand.green700,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: Brand.green700,
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  qtyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  stepper: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.green100,
  },
  qtyValue: {
    fontSize: 20,
    fontWeight: '700',
    minWidth: 36,
    textAlign: 'center',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Spacing.three,
    gap: Spacing.three,
  },
  switchText: {
    flex: 1,
    gap: 2,
  },
  switchTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  switchHint: {
    fontSize: 13,
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.two,
    marginTop: Spacing.three,
  },
  actionBtn: {
    flex: 1,
  },
});
