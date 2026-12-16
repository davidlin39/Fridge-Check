import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Link, router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Screen } from '@/components/screen';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { mealImage } from '@/data/food-images';
import { FoodThumb } from '@/components/food-thumb';
import {
  expiringSoon,
  restockSuggestions,
  stockStatus,
} from '@/domain/inventory';
import { normalizeIngredient, restockRecommendations } from '@/domain/personalization';
import { runningLowSoon } from '@/domain/predictions';
import { suggestMeals } from '@/domain/meals';
import { UNIT_LABELS } from '@/domain/categories';
import { Brand, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAppStore } from '@/store/AppContext';
import { useAuth } from '@/store/AuthContext';

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

function expiryLabel(daysLeft: number): string {
  if (daysLeft < 0) return 'Expired';
  if (daysLeft === 0) return 'Today';
  if (daysLeft === 1) return 'Tomorrow';
  return `${daysLeft}d left`;
}

function expiryTone(daysLeft: number): BadgeTone {
  if (daysLeft <= 1) return 'red';
  if (daysLeft <= 3) return 'amber';
  return 'neutral';
}

export default function HomeScreen() {
  const theme = useTheme();
  const {
    state,
    predictions,
    addListItem,
    syncError,
    migrationOffer,
    importLegacyData,
    dismissMigration,
    dismissRecommendation,
  } = useAppStore();
  const { displayName } = useAuth();
  const userName = displayName ?? 'there';
  const [importing, setImporting] = useState(false);

  const lowCount = state.inventory.filter((it) => stockStatus(it) === 'low').length;
  const expiring = expiringSoon(state.inventory, 4).slice(0, 3);
  const listOpen = state.shoppingList.filter((it) => !it.checked);
  const suggestions = restockSuggestions(state.inventory).slice(0, 4);
  const onList = new Set(listOpen.map((it) => it.name.toLowerCase()));
  const meals = suggestMeals(state.inventory, 4);
  const lastScan = state.scans[0];

  const essentials = useMemo(
    () =>
      restockRecommendations({
        inventory: state.inventory,
        scans: state.scans,
        purchases: state.purchases,
        preferences: state.preferences,
        listNames: new Set(
          state.shoppingList.filter((it) => !it.checked).map((it) => it.name),
        ),
      }).slice(0, 5),
    [state],
  );
  const confirmed = essentials.filter((r) => !r.requiresConfirmation);

  // "Running low soon" — forecast-driven; deduped against essentials,
  // list rows, and disabled/dismissed prefs so cards never duplicate.
  const soon = useMemo(() => {
    if (!state.predictionPrefs.autoSuggest) return [];
    const suppress = new Set<string>(essentials.map((r) => r.key));
    for (const it of listOpen) suppress.add(normalizeIngredient(it.name));
    for (const p of state.preferences) {
      if (
        p.preference === 'never' ||
        (p.dismissedUntil && new Date(p.dismissedUntil) > new Date())
      ) {
        suppress.add(p.normalizedName);
      }
    }
    return runningLowSoon(predictions, state.predictionPrefs, suppress).slice(0, 5);
    // essentials + listOpen derived from the same state — fine to track via state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [predictions, state.predictionPrefs, state.preferences]);

  const addEssential = (r: (typeof essentials)[number]) =>
    addListItem({
      name: r.name,
      category: r.category,
      quantity: r.quantity,
      unit: r.unit,
      source: 'restock',
      reason: r.explanation,
    });

  return (
    <Screen
      header={
        <View style={styles.header}>
          <View style={styles.headerTop}>
            <View style={styles.logoRow}>
              <View style={styles.logoMark}>
                <Ionicons name="leaf" size={17} color="#FFFFFF" />
              </View>
              <Text style={[styles.logoText, { color: theme.text }]}>Fridge Check</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Profile and settings"
              onPress={() => router.push('/settings')}
              style={[styles.avatarBtn, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <Text style={styles.avatarText}>{userName[0]?.toUpperCase()}</Text>
            </Pressable>
          </View>
          <Text style={[styles.greeting, { color: theme.text }]}>
            {greeting()}, {userName}
          </Text>
          <Text style={[styles.subGreeting, { color: theme.textSecondary }]}>
            Here&apos;s what your kitchen looks like today.
          </Text>
        </View>
      }>
      {syncError && (
        <Card style={styles.syncCard}>
          <Ionicons name="cloud-offline-outline" size={18} color={Brand.amber} />
          <Text style={styles.syncText}>
            Offline — changes are saved locally and will sync when you&apos;re back.
          </Text>
        </Card>
      )}

      {migrationOffer && (
        <Card style={styles.migrateCard}>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: theme.text }]}>
              Import your saved items
            </Text>
            <Badge label="One-time" tone="green" />
          </View>
          <Text style={[styles.migrateText, { color: theme.textSecondary }]}>
            We found inventory and list data saved on this device. Import it
            into your account?
          </Text>
          <View style={styles.migrateActions}>
            <Pressable
              accessibilityRole="button"
              style={styles.migratePrimary}
              disabled={importing}
              onPress={() =>
                void (async () => {
                  setImporting(true);
                  try {
                    await importLegacyData();
                  } catch {
                    // surfaced via syncError banner
                  } finally {
                    setImporting(false);
                  }
                })()
              }>
              <Text style={styles.migratePrimaryText}>
                {importing ? 'Importing…' : 'Import'}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={styles.migrateSecondary}
              onPress={() => void dismissMigration()}>
              <Text style={styles.migrateSecondaryText}>Not now</Text>
            </Pressable>
          </View>
        </Card>
      )}

      <View style={styles.statsRow}>
        <StatCard label="In stock" value={state.inventory.length} icon="cube-outline" />
        <StatCard label="Running low" value={lowCount} icon="alert-circle-outline" accent={Brand.amber} />
        <StatCard label="Expiring" value={expiring.length} icon="time-outline" accent={Brand.red} />
        <StatCard label="On the list" value={listOpen.length} icon="cart-outline" accent={Brand.green500} />
      </View>

      <View style={styles.actionsRow}>
        <Link href="/scan" asChild>
          <Pressable style={StyleSheet.flatten([styles.actionCard, { backgroundColor: Brand.green900 }])}>
            <Ionicons name="scan" size={26} color="#FFFFFF" />
            <Text style={styles.actionTitle}>Scan fridge</Text>
            <Text style={styles.actionSub}>Detect what&apos;s inside</Text>
          </Pressable>
        </Link>
        <Link href="/meals" asChild>
          <Pressable style={StyleSheet.flatten([styles.actionCard, { backgroundColor: Brand.green100 }])}>
            <Ionicons name="restaurant" size={26} color={Brand.green900} />
            <Text style={[styles.actionTitle, { color: Brand.green900 }]}>Plan a meal</Text>
            <Text style={[styles.actionSub, { color: Brand.green700 }]}>
              Shop for a recipe
            </Text>
          </Pressable>
        </Link>
      </View>

      {essentials.length > 0 && (
        <Card>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: theme.text }]}>
              Your usual essentials
            </Text>
            {confirmed.length > 1 ? (
              <Pressable
                accessibilityRole="button"
                style={styles.addChip}
                onPress={() => confirmed.forEach(addEssential)}>
                <Ionicons name="add" size={16} color={Brand.green900} />
                <Text style={styles.addChipText}>Add all</Text>
              </Pressable>
            ) : (
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => router.push('/essentials')}>
                <Text style={styles.seeAll}>Manage</Text>
              </Pressable>
            )}
          </View>
          {essentials.map((r, i) => (
            <View
              key={r.key}
              style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}>
              <FoodThumb name={r.name} category={r.category} size={36} />
              <View style={styles.rowText}>
                <Text style={[styles.rowName, { color: theme.text }]}>{r.name}</Text>
                <Text style={[styles.rowMeta, { color: theme.textSecondary }]}>
                  {r.explanation}
                </Text>
              </View>
              <Badge
                label={
                  r.type === 'out' ? 'Out' :
                  r.type === 'low' ? 'Low' :
                  r.type === 'missing' ? 'Missing' : 'Check'
                }
                tone={r.type === 'out' ? 'red' : r.type === 'low' ? 'amber' : 'neutral'}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Add ${r.name} to shopping list`}
                style={styles.addChip}
                onPress={() => addEssential(r)}>
                <Ionicons name="add" size={16} color={Brand.green900} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Dismiss ${r.name}`}
                hitSlop={8}
                onPress={() => dismissRecommendation(r.name)}>
                <Ionicons name="close" size={16} color={theme.textSecondary} />
              </Pressable>
            </View>
          ))}
        </Card>
      )}

      {soon.length > 0 && (
        <Card>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: theme.text }]}>
              Running low soon
            </Text>
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => router.push('/insights')}>
              <Text style={styles.seeAll}>Insights</Text>
            </Pressable>
          </View>
          {soon.map((p, i) => (
            <View
              key={p.key}
              style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}>
              <FoodThumb name={p.name} category={p.category} size={36} />
              <View style={styles.rowText}>
                <Text style={[styles.rowName, { color: theme.text }]}>{p.name}</Text>
                <Text style={[styles.rowMeta, { color: theme.textSecondary }]}>
                  {p.currentQty !== null ? `~${p.currentQty} ${UNIT_LABELS[p.unit]} left` : 'Stock unknown'}
                  {p.daysRemaining !== null
                    ? ` · ~${Math.max(1, Math.ceil(p.daysRemaining))}d`
                    : ''}
                  {p.depletionAt ? ` · out ~${formatDate(p.depletionAt)}` : ''}
                </Text>
                <Text style={[styles.rowMeta, { color: theme.textSecondary }]} numberOfLines={2}>
                  {p.explanation}
                </Text>
              </View>
              <Badge
                label={p.shortage ? 'Meal' : p.confidence === 'high' ? 'Soon' : 'Estimate'}
                tone={p.shortage ? 'red' : p.confidence === 'high' ? 'amber' : 'neutral'}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Add ${p.name} to shopping list`}
                style={styles.addChip}
                onPress={() =>
                  addListItem({
                    name: p.name,
                    category: p.category,
                    quantity: Math.max(1, p.suggestedQty),
                    unit: p.unit,
                    source: 'restock',
                    reason: p.explanation,
                  })
                }>
                <Ionicons name="add" size={16} color={Brand.green900} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Dismiss ${p.name}`}
                hitSlop={8}
                onPress={() => dismissRecommendation(p.name)}>
                <Ionicons name="close" size={16} color={theme.textSecondary} />
              </Pressable>
            </View>
          ))}
        </Card>
      )}

      {expiring.length > 0 && (
        <Card>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: theme.text }]}>Expiring soon</Text>
            <Badge label="Use it or lose it" tone="amber" />
          </View>
          {expiring.map(({ item, daysLeft }, i) => (
            <View
              key={item.id}
              style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}>
              <View style={styles.rowText}>
                <Text style={[styles.rowName, { color: theme.text }]}>{item.name}</Text>
                <Text style={[styles.rowMeta, { color: theme.textSecondary }]}>
                  {item.quantity} {UNIT_LABELS[item.unit]} · {item.location}
                </Text>
              </View>
              <Badge label={expiryLabel(daysLeft)} tone={expiryTone(daysLeft)} />
            </View>
          ))}
        </Card>
      )}

      {suggestions.length > 0 && (
        <Card>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: theme.text }]}>Restock suggestions</Text>
            <Badge label="Learned habits" tone="green" />
          </View>
          {suggestions.map((s, i) => {
            const alreadyOnList = onList.has(s.name.toLowerCase());
            return (
              <View
                key={s.name}
                style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}>
                <View style={styles.rowText}>
                  <Text style={[styles.rowName, { color: theme.text }]}>{s.name}</Text>
                  <Text style={[styles.rowMeta, { color: theme.textSecondary }]}>
                    {s.reason === 'out' ? 'Out of stock' : 'Running low'}
                  </Text>
                </View>
                {alreadyOnList ? (
                  <Badge label="On list" tone="neutral" />
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                      addListItem({
                        name: s.name,
                        category: s.category,
                        quantity: s.quantity,
                        unit: s.unit,
                        source: 'restock',
                        reason: s.reason === 'out' ? 'Out of stock' : 'Running low',
                      })
                    }
                    style={styles.addChip}>
                    <Ionicons name="add" size={16} color={Brand.green900} />
                    <Text style={styles.addChipText}>Add</Text>
                  </Pressable>
                )}
              </View>
            );
          })}
        </Card>
      )}

      <View>
        <View style={styles.sectionHeaderRow}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Tonight&apos;s ideas</Text>
          <Link href="/meals" asChild>
            <Pressable accessibilityRole="button" hitSlop={8}>
              <Text style={styles.seeAll}>See all</Text>
            </Pressable>
          </Link>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.mealRow}>
          {meals.map(({ meal, coverage }) => (
            <MealCard key={meal.id} id={meal.id} name={meal.name} coverage={coverage}
              prepMinutes={meal.prepMinutes}
              onPress={() => router.push({ pathname: '/meals', params: { dish: meal.name } })} />
          ))}
        </ScrollView>
      </View>

      <Card>
        <View style={styles.cardHeader}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Shopping list</Text>
          <Link href="/list" asChild>
            <Pressable accessibilityRole="button" hitSlop={8}>
              <Text style={styles.seeAll}>View all</Text>
            </Pressable>
          </Link>
        </View>
        {listOpen.length === 0 ? (
          <Text style={[styles.rowMeta, { color: theme.textSecondary }]}>
            List is clear — you&apos;re all stocked.
          </Text>
        ) : (
          listOpen.slice(0, 3).map((it, i) => (
            <View
              key={it.id}
              style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}>
              <Ionicons name="ellipse-outline" size={14} color={theme.textSecondary} />
              <View style={styles.rowText}>
                <Text style={[styles.rowName, { color: theme.text }]}>{it.name}</Text>
              </View>
              <Text style={[styles.rowMeta, { color: theme.textSecondary }]}>
                {it.quantity} {UNIT_LABELS[it.unit]}
              </Text>
            </View>
          ))
        )}
        {listOpen.length > 3 && (
          <Text style={[styles.moreText, { color: theme.textSecondary }]}>
            +{listOpen.length - 3} more on the list
          </Text>
        )}
      </Card>

      {lastScan && (
        <Card style={styles.lastScanCard}>
          <View style={styles.scanIcon}>
            <Ionicons name="scan" size={18} color={Brand.green700} />
          </View>
          <View style={styles.rowText}>
            <Text style={[styles.rowName, { color: theme.text }]}>
              Last scan · {lastScan.detections.length} items
            </Text>
            <Text style={[styles.rowMeta, { color: theme.textSecondary }]}>
              {formatDate(lastScan.createdAt)}
            </Text>
          </View>
        </Card>
      )}
    </Screen>
  );
}

function MealCard({
  id,
  name,
  coverage,
  prepMinutes,
  onPress,
}: {
  id: string;
  name: string;
  coverage: number;
  prepMinutes: number;
  onPress: () => void;
}) {
  const theme = useTheme();
  const [imgFailed, setImgFailed] = useState(false);
  const uri = imgFailed ? undefined : mealImage(id);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.mealCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <View style={[styles.mealImage, { backgroundColor: Brand.green100 }]}>
        {uri ? (
          <Image
            source={{ uri }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={150}
            onError={() => setImgFailed(true)}
          />
        ) : (
          <Ionicons name="restaurant" size={26} color={Brand.green700} />
        )}
      </View>
      <View style={styles.mealBody}>
        <Text style={[styles.mealName, { color: theme.text }]} numberOfLines={2}>
          {name}
        </Text>
        <Text style={[styles.mealMeta, { color: theme.textSecondary }]}>
          {Math.round(coverage * 100)}% stocked · ~{prepMinutes}m
        </Text>
      </View>
    </Pressable>
  );
}

function StatCard({
  label,
  value,
  icon,
  accent = Brand.green700,
}: {
  label: string;
  value: number;
  icon: keyof typeof Ionicons.glyphMap;
  accent?: string;
}) {
  const theme = useTheme();
  return (
    <Card style={styles.statCard}>
      <Ionicons name={icon} size={18} color={accent} />
      <Text style={[styles.statValue, { color: theme.text }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: theme.textSecondary }]}>{label}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
    gap: Spacing.one,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.two,
  },
  logoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  logoMark: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: Brand.green900,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  avatarBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: Brand.green900,
    fontSize: 16,
    fontWeight: '700',
  },
  greeting: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  subGreeting: {
    fontSize: 15,
  },
  statsRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  statCard: {
    flex: 1,
    gap: 3,
    padding: Spacing.two + 4,
  },
  statValue: {
    fontSize: 22,
    fontWeight: '800',
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  actionCard: {
    flex: 1,
    borderRadius: Radius.md,
    padding: Spacing.three,
    gap: 6,
    minHeight: 116,
    justifyContent: 'flex-end',
  },
  actionTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  actionSub: {
    color: Brand.green300,
    fontSize: 12,
    fontWeight: '600',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.two,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.two,
    gap: Spacing.two,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  rowName: {
    fontSize: 15,
    fontWeight: '600',
  },
  rowMeta: {
    fontSize: 13,
  },
  addChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Brand.green100,
    borderRadius: Radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  addChipText: {
    color: Brand.green900,
    fontSize: 13,
    fontWeight: '700',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.two,
    paddingHorizontal: Spacing.one,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  seeAll: {
    color: Brand.green700,
    fontSize: 14,
    fontWeight: '600',
  },
  mealRow: {
    gap: Spacing.two,
    paddingRight: Spacing.three,
  },
  mealCard: {
    width: 150,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  mealImage: {
    height: 88,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mealBody: {
    padding: Spacing.two + 4,
    gap: 2,
  },
  mealName: {
    fontSize: 14,
    fontWeight: '700',
  },
  mealMeta: {
    fontSize: 12,
  },
  moreText: {
    fontSize: 13,
    marginTop: Spacing.one,
  },
  syncCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    backgroundColor: Brand.amberSoft,
  },
  syncText: {
    flex: 1,
    color: Brand.amber,
    fontSize: 13,
    fontWeight: '600',
  },
  migrateCard: {
    borderWidth: 1,
    borderColor: Brand.green300,
  },
  migrateText: {
    fontSize: 14,
    marginBottom: Spacing.two,
  },
  migrateActions: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  migratePrimary: {
    backgroundColor: Brand.green900,
    borderRadius: Radius.sm,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  migratePrimaryText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  migrateSecondary: {
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  migrateSecondaryText: {
    color: Brand.green700,
    fontSize: 14,
    fontWeight: '600',
  },
  lastScanCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  scanIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Brand.green100,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
