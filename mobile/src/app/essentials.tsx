/**
 * My Essentials — learned habits and per-ingredient preferences.
 *
 * Shows what the app has learned (purchases, scan sightings, restock
 * frequency) and lets the user override it: always keep stocked, never
 * recommend, restore dismissed. No raw scores — only habit statements.
 */

import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FoodThumb } from '@/components/food-thumb';
import { Card } from '@/components/ui/card';
import { Brand, Spacing } from '@/constants/theme';
import {
  COMMON_STAPLES,
  classify,
  hasSufficientHistory,
  ingredientProfile,
  normalizeIngredient,
  stapleScore,
  type StapleClass,
} from '@/domain/personalization';
import type { IngredientPreference } from '@/domain/types';
import { useTheme } from '@/hooks/use-theme';
import { useAppStore } from '@/store/AppContext';

const CLASS_LABEL: Record<StapleClass, string | null> = {
  staple: 'Regular staple',
  frequent: 'Frequently purchased',
  occasional: 'Occasional',
  rare: null,
  insufficient: null,
};

export default function EssentialsScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const {
    state,
    alwaysStock,
    stopAlwaysStocking,
    disableRecommendations,
    enableRecommendations,
    restoreRecommendation,
  } = useAppStore();

  const now = useMemo(() => new Date(), []);
  const sufficient = hasSufficientHistory({ scans: state.scans, purchases: state.purchases });

  /** One learned habit row per known ingredient, best-first. */
  const habits = useMemo(() => {
    const names = new Map<string, string>();
    const add = (n: string) => {
      const k = normalizeIngredient(n);
      if (k && !names.has(k)) names.set(k, n);
    };
    for (const it of state.inventory) add(it.name);
    for (const p of state.purchases) add(p.name);
    for (const s of state.scans) for (const d of s.detections) add(d.name);

    const hasScans = state.scans.length > 0;
    const hasPurchases = state.purchases.length > 0;
    return [...names.entries()]
      .map(([key, name]) => {
        const profile = ingredientProfile(name, {
          scans: state.scans,
          purchases: state.purchases,
          inventory: state.inventory,
          now,
        });
        const score = stapleScore(profile, { hasScans, hasPurchases });
        return { key, name: profile.displayName, profile, cls: classify(score, profile.observations) };
      })
      .filter((h) => h.cls !== 'insufficient' && h.profile.observations > 0)
      .sort((a, b) => b.profile.observations - a.profile.observations);
  }, [state, now]);

  const prefFor = (key: string): IngredientPreference | undefined =>
    state.preferences.find((p) => p.normalizedName === key);

  const dismissed = state.preferences.filter(
    (p) => p.dismissedUntil && new Date(p.dismissedUntil) > now,
  );
  const disabled = state.preferences.filter((p) => p.preference === 'never');
  const manualStaples = state.preferences.filter((p) => p.preference === 'always');

  return (
    <View style={[styles.root, { backgroundColor: theme.background, paddingTop: insets.top + Spacing.two }]}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={() => router.back()}
          style={[styles.closeBtn, { backgroundColor: theme.backgroundElement }]}
          hitSlop={8}>
          <Ionicons name="chevron-down" size={20} color={theme.text} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: theme.text }]}>My Essentials</Text>
        <View style={styles.closeBtn} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {!sufficient && (
          <Card>
            <Text style={[styles.cardTitle, { color: theme.text }]}>
              Start with the basics
            </Text>
            <Text style={[styles.body, { color: theme.textSecondary }]}>
              Not enough history yet — mark the staples you always keep, and
              recommendations will improve as you scan and shop.
            </Text>
            <View style={styles.chips}>
              {COMMON_STAPLES.map((s) => {
                const key = normalizeIngredient(s.name);
                const active = prefFor(key)?.preference === 'always';
                return (
                  <Pressable
                    key={s.name}
                    accessibilityRole="button"
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() =>
                      active ? stopAlwaysStocking(s.name) : alwaysStock(s.name, { unit: s.unit })
                    }>
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {s.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </Card>
        )}

        {habits.length > 0 && (
          <>
            <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>
              LEARNED HABITS
            </Text>
            <Card style={styles.group}>
              {habits.map((h, i) => {
                const pref = prefFor(h.key);
                const always = pref?.preference === 'always' || Boolean(
                  state.inventory.find(
                    (it) => normalizeIngredient(it.name) === h.key,
                  )?.staple,
                );
                const never = pref?.preference === 'never';
                return (
                  <View
                    key={h.key}
                    style={[styles.habitRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}>
                    <FoodThumb name={h.name} category={h.profile.category} size={38} />
                    <View style={styles.habitText}>
                      <Text style={[styles.rowTitle, { color: theme.text }]}>{h.name}</Text>
                      <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                        {habitStatsLine(h.profile)}
                      </Text>
                      {CLASS_LABEL[h.cls] && (
                        <Text style={styles.habitTag}>{CLASS_LABEL[h.cls]}</Text>
                      )}
                    </View>
                    <View style={styles.habitControls}>
                      <Switch
                        value={always}
                        onValueChange={(v) =>
                          v ? alwaysStock(h.name) : stopAlwaysStocking(h.name)
                        }
                        trackColor={{ false: theme.backgroundElement, true: Brand.green500 }}
                        thumbColor="#FFFFFF"
                        accessibilityLabel={`Always keep ${h.name} stocked`}
                      />
                      <Pressable
                        accessibilityRole="button"
                        hitSlop={6}
                        onPress={() =>
                          never ? enableRecommendations(h.name) : disableRecommendations(h.name)
                        }>
                        <Text style={[styles.miniLink, never && { color: Brand.red }]}>
                          {never ? 'Re-enable' : "Don't suggest"}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </Card>
          </>
        )}

        {manualStaples.length > 0 && (
          <>
            <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>
              ALWAYS STOCKED
            </Text>
            <Card style={styles.group}>
              {manualStaples.map((p, i) => (
                <View
                  key={p.id}
                  style={[styles.habitRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}>
                  <View style={styles.habitText}>
                    <Text style={[styles.rowTitle, { color: theme.text }]}>{p.displayName}</Text>
                    <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                      {p.preferredQuantity
                        ? `Keep ${p.preferredQuantity} ${p.preferredUnit ?? 'count'}`
                        : 'Always keep stocked'}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    hitSlop={8}
                    onPress={() => stopAlwaysStocking(p.displayName)}>
                    <Ionicons name="star" size={18} color={Brand.amber} />
                  </Pressable>
                </View>
              ))}
            </Card>
          </>
        )}

        {dismissed.length > 0 && (
          <>
            <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>
              DISMISSED
            </Text>
            <Card style={styles.group}>
              {dismissed.map((p, i) => (
                <View
                  key={p.id}
                  style={[styles.habitRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}>
                  <View style={styles.habitText}>
                    <Text style={[styles.rowTitle, { color: theme.text }]}>{p.displayName}</Text>
                    <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                      Hidden until {new Date(p.dismissedUntil!).toLocaleDateString()}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    hitSlop={8}
                    onPress={() => restoreRecommendation(p.displayName)}>
                    <Text style={styles.miniLink}>Restore</Text>
                  </Pressable>
                </View>
              ))}
            </Card>
          </>
        )}

        {disabled.length > 0 && (
          <>
            <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>
              NOT SUGGESTED
            </Text>
            <Card style={styles.group}>
              {disabled.map((p, i) => (
                <View
                  key={p.id}
                  style={[styles.habitRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}>
                  <View style={styles.habitText}>
                    <Text style={[styles.rowTitle, { color: theme.text }]}>{p.displayName}</Text>
                    <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                      Recommendations off
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    hitSlop={8}
                    onPress={() => enableRecommendations(p.displayName)}>
                    <Text style={styles.miniLink}>Re-enable</Text>
                  </Pressable>
                </View>
              ))}
            </Card>
          </>
        )}

        {sufficient && habits.length === 0 && manualStaples.length === 0 && (
          <Card>
            <Text style={[styles.body, { color: theme.textSecondary }]}>
              No staples learned yet — keep scanning and checking off
              purchases, or mark staples in My Fridge.
            </Text>
          </Card>
        )}
      </ScrollView>
    </View>
  );
}

function habitStatsLine(p: ReturnType<typeof ingredientProfile>): string {
  const bits: string[] = [];
  if (p.batchesWindow > 0) bits.push(`Purchased ${p.batchesWindow}× this month`);
  else if (p.batchesTotal > 0) bits.push(`Purchased ${p.batchesTotal}× total`);
  if (p.scanCount > 0 && p.scanTotal > 0) {
    bits.push(`seen in ${p.scanCount} of your last ${p.scanTotal} scans`);
  }
  if (p.daysSinceObserved !== null && p.daysSinceObserved <= 30) {
    bits.push(`last observed ${Math.floor(p.daysSinceObserved)}d ago`);
  }
  return bits.join(' · ') || 'In your history';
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
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 17, fontWeight: '700' },
  content: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.five,
    gap: Spacing.two,
  },
  cardTitle: { fontSize: 17, fontWeight: '700', marginBottom: Spacing.one },
  body: { fontSize: 14, marginBottom: Spacing.two },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: {
    backgroundColor: Brand.green100,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chipActive: { backgroundColor: Brand.green900 },
  chipText: { color: Brand.green900, fontSize: 13, fontWeight: '600' },
  chipTextActive: { color: '#FFFFFF' },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginTop: Spacing.three,
    marginBottom: Spacing.one,
    paddingHorizontal: Spacing.one,
  },
  group: { padding: 0, overflow: 'hidden' },
  habitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
  },
  habitText: { flex: 1, gap: 2 },
  habitControls: { alignItems: 'flex-end', gap: 4 },
  habitTag: {
    fontSize: 11,
    fontWeight: '700',
    color: Brand.green700,
    letterSpacing: 0.3,
  },
  rowTitle: { fontSize: 15, fontWeight: '600' },
  rowSub: { fontSize: 13 },
  miniLink: { fontSize: 12, fontWeight: '600', color: Brand.green700 },
});
