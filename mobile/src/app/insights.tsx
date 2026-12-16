/**
 * Insights — consumption intelligence from real user data only.
 * 7 / 30 / 90-day windows: consumption trends, purchase cadence, most
 * cooked meals, upcoming shortages, and forecast accuracy.
 */

import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FoodThumb } from '@/components/food-thumb';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Brand, Spacing } from '@/constants/theme';
import { UNIT_LABELS } from '@/domain/categories';
import {
  consumptionTotals,
  cookedMealStats,
  deriveEvents,
  evaluateSnapshots,
  purchaseStats,
} from '@/domain/predictions';
import { useTheme } from '@/hooks/use-theme';
import { useAppStore } from '@/store/AppContext';

const RANGES = [
  { days: 7, label: '7d' },
  { days: 30, label: '30d' },
  { days: 90, label: '90d' },
] as const;

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const CONFIDENCE_TONE: Record<string, BadgeTone> = {
  high: 'green',
  medium: 'amber',
  low: 'neutral',
  insufficient: 'neutral',
};

export default function InsightsScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { state, predictions } = useAppStore();
  const [windowDays, setWindowDays] = useState<number>(30);
  const now = useMemo(() => new Date(), []);

  const events = useMemo(
    () =>
      deriveEvents({
        purchases: state.purchases,
        consumptions: state.consumptions,
        scans: state.scans,
        events: state.inventoryEvents,
      }),
    [state.purchases, state.consumptions, state.scans, state.inventoryEvents],
  );

  const consumed = useMemo(
    () => consumptionTotals(events, windowDays, now).slice(0, 6),
    [events, windowDays, now],
  );
  const bought = useMemo(
    () => purchaseStats(state.purchases, windowDays, now).slice(0, 6),
    [state.purchases, windowDays, now],
  );
  const cooked = useMemo(
    () => cookedMealStats(state.consumptions, windowDays, now).slice(0, 6),
    [state.consumptions, windowDays, now],
  );
  const shortages = useMemo(
    () =>
      predictions
        .filter(
          (p) =>
            (p.shortage && p.confidence !== 'insufficient') ||
            (p.depletionAt && p.confidence !== 'insufficient'),
        )
        .sort(
          (a, b) =>
            (a.shortage?.at ?? a.depletionAt ?? '9999').localeCompare(
              b.shortage?.at ?? b.depletionAt ?? '9999',
            ),
        )
        .slice(0, 6),
    [predictions],
  );
  const accuracy = useMemo(
    () => evaluateSnapshots(state.predictionSnapshots, events),
    [state.predictionSnapshots, events],
  );

  const maxConsumed = consumed[0]?.qty ?? 0;
  const hasData = consumed.length || bought.length || cooked.length || shortages.length;

  return (
    <View style={[styles.root, { backgroundColor: theme.background, paddingTop: insets.top + Spacing.two }]}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          style={[styles.closeBtn, { backgroundColor: theme.backgroundElement }]}
          hitSlop={8}>
          <Ionicons name="chevron-back" size={20} color={theme.text} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: theme.text }]}>Insights</Text>
        <View style={styles.closeBtn} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.rangeRow}>
          {RANGES.map((r) => (
            <Pressable
              key={r.days}
              accessibilityRole="button"
              style={[styles.rangeChip, windowDays === r.days && styles.rangeChipActive]}
              onPress={() => setWindowDays(r.days)}>
              <Text
                style={[
                  styles.rangeChipText,
                  windowDays === r.days && styles.rangeChipTextActive,
                ]}>
                {r.label}
              </Text>
            </Pressable>
          ))}
        </View>

        {!hasData && (
          <Card>
            <Text style={[styles.cardTitle, { color: theme.text }]}>Nothing to see yet</Text>
            <Text style={[styles.body, { color: theme.textSecondary }]}>
              Insights appear once you scan your fridge, check off purchases,
              or mark meals as cooked. Forecasts improve as history grows.
            </Text>
          </Card>
        )}

        {consumed.length > 0 && (
          <>
            <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>
              CONSUMED IN {windowDays} DAYS
            </Text>
            <Card style={styles.group}>
              {consumed.map((c, i) => (
                <View
                  key={c.key}
                  style={[styles.row, i > 0 && styles.rowBorder, { borderTopColor: theme.border }]}>
                  <FoodThumb name={c.name} category="other" size={32} />
                  <View style={styles.rowText}>
                    <Text style={[styles.rowTitle, { color: theme.text }]}>{c.name}</Text>
                    <View style={[styles.barTrack, { backgroundColor: theme.backgroundElement }]}>
                      <View
                        style={[
                          styles.barFill,
                          { width: `${Math.max(6, (c.qty / maxConsumed) * 100)}%` },
                        ]}
                      />
                    </View>
                  </View>
                  <Text style={[styles.rowValue, { color: theme.text }]}>
                    {c.qty} {UNIT_LABELS[c.unit]}
                  </Text>
                </View>
              ))}
            </Card>
          </>
        )}

        {bought.length > 0 && (
          <>
            <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>
              MOST PURCHASED · {windowDays} DAYS
            </Text>
            <Card style={styles.group}>
              {bought.map((b, i) => (
                <View
                  key={b.key}
                  style={[styles.row, i > 0 && styles.rowBorder, { borderTopColor: theme.border }]}>
                  <View style={styles.rowText}>
                    <Text style={[styles.rowTitle, { color: theme.text }]}>{b.name}</Text>
                    <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                      {b.avgIntervalDays !== null
                        ? `every ~${Math.round(b.avgIntervalDays)}d`
                        : 'first repeat pending'}
                      {' · last '}
                      {fmtDate(b.lastAt)}
                    </Text>
                  </View>
                  <Badge
                    label={`${b.batches}×`}
                    tone={b.batches >= 3 ? 'green' : 'neutral'}
                  />
                </View>
              ))}
            </Card>
          </>
        )}

        {cooked.length > 0 && (
          <>
            <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>
              MOST COOKED · {windowDays} DAYS
            </Text>
            <Card style={styles.group}>
              {cooked.map((m, i) => (
                <View
                  key={m.name}
                  style={[styles.row, i > 0 && styles.rowBorder, { borderTopColor: theme.border }]}>
                  <Ionicons name="restaurant-outline" size={18} color={Brand.green700} />
                  <View style={styles.rowText}>
                    <Text style={[styles.rowTitle, { color: theme.text }]}>{m.name}</Text>
                    <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                      last {fmtDate(m.lastAt)}
                    </Text>
                  </View>
                  <Badge label={`${m.count}×`} tone="neutral" />
                </View>
              ))}
            </Card>
          </>
        )}

        {shortages.length > 0 && (
          <>
            <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>
              UPCOMING SHORTAGES
            </Text>
            <Card style={styles.group}>
              {shortages.map((p, i) => (
                <View
                  key={p.key}
                  style={[styles.row, i > 0 && styles.rowBorder, { borderTopColor: theme.border }]}>
                  <FoodThumb name={p.name} category={p.category} size={32} />
                  <View style={styles.rowText}>
                    <Text style={[styles.rowTitle, { color: theme.text }]}>{p.name}</Text>
                    <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                      {p.shortage
                        ? `short ~${p.shortage.shortBy} ${UNIT_LABELS[p.unit]} for ${p.shortage.mealName} (${fmtDate(p.shortage.at)})`
                        : `runs out ~${p.depletionAt ? fmtDate(p.depletionAt) : 'soon'}`}
                    </Text>
                    <Text style={[styles.rowSub, { color: theme.textSecondary }]} numberOfLines={2}>
                      {p.explanation}
                    </Text>
                  </View>
                  <Badge label={p.confidence} tone={CONFIDENCE_TONE[p.confidence] ?? 'neutral'} />
                </View>
              ))}
            </Card>
          </>
        )}

        {accuracy.evaluated > 0 && (
          <>
            <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>
              FORECAST ACCURACY
            </Text>
            <Card>
              <Text style={[styles.body, { color: theme.textSecondary }]}>
                {accuracy.evaluated} prediction{accuracy.evaluated === 1 ? '' : 's'} confirmed so
                far
                {accuracy.depletionMaeDays !== null
                  ? ` · off by ~${accuracy.depletionMaeDays.toFixed(1)} days on average`
                  : ''}
                {accuracy.withinTwoDaysPct !== null
                  ? ` · ${Math.round(accuracy.withinTwoDaysPct)}% within 2 days`
                  : ''}
                .
              </Text>
            </Card>
          </>
        )}
      </ScrollView>
    </View>
  );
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
  rangeRow: { flexDirection: 'row', gap: Spacing.two, marginBottom: Spacing.two },
  rangeChip: {
    backgroundColor: Brand.green100,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 7,
  },
  rangeChipActive: { backgroundColor: Brand.green900 },
  rangeChipText: { color: Brand.green900, fontSize: 13, fontWeight: '700' },
  rangeChipTextActive: { color: '#FFFFFF' },
  cardTitle: { fontSize: 17, fontWeight: '700', marginBottom: Spacing.one },
  body: { fontSize: 14, marginBottom: Spacing.two, lineHeight: 20 },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginTop: Spacing.three,
    marginBottom: Spacing.one,
    paddingHorizontal: Spacing.one,
  },
  group: { padding: 0, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
  },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth },
  rowText: { flex: 1, gap: 3 },
  rowTitle: { fontSize: 15, fontWeight: '600' },
  rowSub: { fontSize: 12 },
  rowValue: { fontSize: 13, fontWeight: '700' },
  barTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  barFill: {
    height: 6,
    borderRadius: 3,
    backgroundColor: Brand.green500,
  },
});
