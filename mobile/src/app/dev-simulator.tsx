/**
 * Dev-only prediction simulator — `__DEV__` gated, never reachable in a
 * production build. Runs the Phase 7 engine against the deterministic
 * 90-day fixture in src/dev/simulator.ts. Everything is computed
 * in-memory: nothing touches the store, storage, Supabase, or any real
 * user account.
 */

import { Ionicons } from '@expo/vector-icons';
import { Redirect, router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FoodThumb } from '@/components/food-thumb';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Brand, Spacing } from '@/constants/theme';
import { UNIT_LABELS } from '@/domain/categories';
import {
  backtest,
  generateSimulation,
  nextTruthDepletion,
  predictAt,
  SIM_DAYS,
  SIM_START_ISO,
  type BacktestResult,
} from '@/dev/simulator';
import { useTheme } from '@/hooks/use-theme';
import type { BadgeTone } from '@/components/ui/badge';

const CONFIDENCE_TONE: Record<string, BadgeTone> = {
  high: 'green',
  medium: 'amber',
  low: 'neutral',
  insufficient: 'neutral',
};

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export default function DevSimulatorScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [day, setDay] = useState(60);
  const [result, setResult] = useState<BacktestResult | null>(null);

  const sim = useMemo(() => generateSimulation(42), []);
  const { now, predictions } = useMemo(() => predictAt(sim, day), [sim, day]);

  if (!__DEV__) return <Redirect href="/" />;

  const simDate = fmtDate(now.toISOString());
  const interesting = predictions.filter(
    (p) => p.confidence !== 'insufficient' || p.currentQty !== null,
  );

  return (
    <View
      style={[
        styles.root,
        { backgroundColor: theme.background, paddingTop: insets.top + Spacing.two },
      ]}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          style={[styles.closeBtn, { backgroundColor: theme.backgroundElement }]}
          hitSlop={8}>
          <Ionicons name="chevron-back" size={20} color={theme.text} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: theme.text }]}>Prediction Simulator</Text>
        <View style={styles.closeBtn} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Card>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Simulated time</Text>
          <Text style={[styles.body, { color: theme.textSecondary }]}>
            Deterministic fixture · {sim.days} days from {fmtDate(SIM_START_ISO)} · all data
            lives in memory — nothing is written to your account or database.
          </Text>
          <View style={styles.stepperRow}>
            <Pressable
              accessibilityRole="button"
              style={styles.stepBtn}
              disabled={day <= 0}
              onPress={() => setDay(Math.max(0, day - 7))}>
              <Text style={styles.stepBtnText}>−7d</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={styles.stepBtn}
              disabled={day <= 0}
              onPress={() => setDay(Math.max(0, day - 1))}>
              <Text style={styles.stepBtnText}>−1d</Text>
            </Pressable>
            <View style={styles.dayLabel}>
              <Text style={[styles.dayNum, { color: theme.text }]}>Day {day}</Text>
              <Text style={[styles.dayDate, { color: theme.textSecondary }]}>{simDate}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              style={styles.stepBtn}
              disabled={day >= SIM_DAYS - 1}
              onPress={() => setDay(Math.min(SIM_DAYS - 1, day + 1))}>
              <Text style={styles.stepBtnText}>+1d</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={styles.stepBtn}
              disabled={day >= SIM_DAYS - 1}
              onPress={() => setDay(Math.min(SIM_DAYS - 1, day + 7))}>
              <Text style={styles.stepBtnText}>+7d</Text>
            </Pressable>
          </View>
        </Card>

        <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>
          PREDICTED VS ACTUAL DEPLETION
        </Text>
        <Card style={styles.group}>
          {interesting.map((p, i) => {
            const actual = nextTruthDepletion(sim, p.key, now.toISOString());
            const errDays =
              p.depletionAt && actual
                ? Math.abs(Date.parse(p.depletionAt) - Date.parse(actual.at)) / 86_400_000
                : null;
            return (
              <View
                key={p.key}
                style={[styles.row, i > 0 && styles.rowBorder, { borderTopColor: theme.border }]}>
                <FoodThumb name={p.name} category={p.category} size={32} />
                <View style={styles.rowText}>
                  <Text style={[styles.rowTitle, { color: theme.text }]}>{p.name}</Text>
                  <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                    {p.currentQty !== null
                      ? `${p.currentQty} ${UNIT_LABELS[p.unit]} on hand`
                      : 'quantity unknown'}
                    {p.dailyRate !== null
                      ? ` · ${p.dailyRate.toFixed(2)} ${UNIT_LABELS[p.unit]}/day`
                      : ''}
                  </Text>
                  <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                    {p.depletionAt ? `predicted out ${fmtDate(p.depletionAt)}` : 'no depletion forecast'}
                    {actual ? ` · actually out ${fmtDate(actual.at)}` : ' · no confirmed stockout ahead'}
                    {errDays !== null ? ` · off ${errDays.toFixed(1)}d` : ''}
                  </Text>
                  <Text style={[styles.rowSub, { color: theme.textSecondary }]} numberOfLines={2}>
                    {p.explanation}
                  </Text>
                </View>
                <Badge label={p.confidence} tone={CONFIDENCE_TONE[p.confidence] ?? 'neutral'} />
              </View>
            );
          })}
        </Card>

        <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>BACKTEST</Text>
        <Card>
          <Text style={[styles.body, { color: theme.textSecondary }]}>
            Replays the engine every 7 days from day 21 — each checkpoint only sees past
            data. Predictions resolve against confirmed outcomes; restocked predictions are
            excluded, never counted as hits.
          </Text>
          <Pressable
            accessibilityRole="button"
            style={styles.runBtn}
            onPress={() => setResult(backtest(sim))}>
            <Ionicons name="play" size={16} color="#FFFFFF" />
            <Text style={styles.runBtnText}>Run backtest</Text>
          </Pressable>
          {result && (
            <View style={styles.metrics}>
              <Metric label="Checkpoints" value={`${result.checkpoints.length}`} />
              <Metric label="Snapshots" value={`${result.snapshots.length}`} />
              <Metric label="Confirmed" value={`${result.evaluation.evaluated}`} />
              <Metric
                label="MAE (days)"
                value={result.truthMaeDays !== null ? result.truthMaeDays.toFixed(1) : '—'}
              />
              <Metric
                label="Within 2d"
                value={
                  result.truthWithinTwoDaysPct !== null
                    ? `${Math.round(result.truthWithinTwoDaysPct)}%`
                    : '—'
                }
              />
              <Metric
                label="Rate MAE"
                value={result.evaluation.rateMae !== null ? result.evaluation.rateMae.toFixed(2) : '—'}
              />
            </View>
          )}
        </Card>

        {result && result.comparisons.length > 0 && (
          <Card style={styles.group}>
            {result.comparisons.slice(0, 20).map((c, i) => (
              <View
                key={`${c.key}-${c.predictedAt}`}
                style={[styles.row, i > 0 && styles.rowBorder, { borderTopColor: theme.border }]}>
                <View style={styles.rowText}>
                  <Text style={[styles.rowTitle, { color: theme.text }]}>{c.name}</Text>
                  <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                    on {fmtDate(c.predictedAt)} predicted {fmtDate(c.predictedDepletionAt)} ·
                    actual {fmtDate(c.actualDepletionAt)}
                  </Text>
                </View>
                <Badge
                  label={`±${c.errorDays.toFixed(1)}d`}
                  tone={c.errorDays <= 2 ? 'green' : 'amber'}
                />
              </View>
            ))}
          </Card>
        )}
      </ScrollView>
    </View>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  const theme = useTheme();
  return (
    <View style={styles.metric}>
      <Text style={[styles.metricValue, { color: theme.text }]}>{value}</Text>
      <Text style={[styles.metricLabel, { color: theme.textSecondary }]}>{label}</Text>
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
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: Spacing.two,
  },
  stepBtn: {
    backgroundColor: Brand.green100,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  stepBtnText: { color: Brand.green900, fontSize: 13, fontWeight: '700' },
  dayLabel: { flex: 1, alignItems: 'center' },
  dayNum: { fontSize: 17, fontWeight: '700' },
  dayDate: { fontSize: 12 },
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
  runBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: Brand.green900,
    borderRadius: 12,
    paddingVertical: 10,
    marginTop: Spacing.two,
  },
  runBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  metrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.three,
    marginTop: Spacing.three,
  },
  metric: { minWidth: 70 },
  metricValue: { fontSize: 18, fontWeight: '700' },
  metricLabel: { fontSize: 11 },
});
