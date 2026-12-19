/**
 * Dedicated full-screen weekly meal planner route (`/planner`) with
 * dietary preferences drawer and the interactive WeeklyPlanner calendar.
 */

import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { WeeklyPlanner } from '@/components/weekly-planner';
import { Card } from '@/components/ui/card';
import { Brand, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAppStore } from '@/store/AppContext';

const DIETARY_TAGS = [
  'vegetarian',
  'vegan',
  'gluten-free',
  'dairy-free',
  'nut-free',
  'high-protein',
  'low-carb',
];

const TIME_OPTIONS: (number | undefined)[] = [undefined, 30, 45, 60];

export default function PlannerScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { state, setDietaryPrefs } = useAppStore();
  const [showPrefs, setShowPrefs] = useState(false);

  const toggleTag = (tag: string) =>
    setDietaryPrefs({
      ...state.dietary,
      tags: state.dietary.tags.includes(tag)
        ? state.dietary.tags.filter((t) => t !== tag)
        : [...state.dietary.tags, tag],
    });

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
          style={[styles.navBtn, { backgroundColor: theme.backgroundElement }]}
          hitSlop={8}>
          <Ionicons name="chevron-down" size={20} color={theme.text} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: theme.text }]}>Weekly Planner</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dietary preferences"
          onPress={() => setShowPrefs((v) => !v)}
          style={[
            styles.navBtn,
            { backgroundColor: showPrefs ? Brand.green100 : theme.backgroundElement },
          ]}
          hitSlop={8}>
          <Ionicons
            name="options-outline"
            size={18}
            color={showPrefs ? Brand.green700 : theme.text}
          />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.four }]}
        showsVerticalScrollIndicator={false}>
        {showPrefs && (
          <Card style={styles.prefsCard}>
            <Text style={[styles.prefsTitle, { color: theme.text }]}>Dietary preferences</Text>
            <View style={styles.chips}>
              {DIETARY_TAGS.map((t) => {
                const active = state.dietary.tags.includes(t);
                return (
                  <Pressable
                    key={t}
                    accessibilityRole="button"
                    onPress={() => toggleTag(t)}
                    style={[styles.chip, active && styles.chipActive]}>
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{t}</Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.chips}>
              <Text style={[styles.prefLabel, { color: theme.textSecondary }]}>Max time:</Text>
              {TIME_OPTIONS.map((m) => {
                const active = state.dietary.maxMinutes === m;
                return (
                  <Pressable
                    key={m ?? 'any'}
                    accessibilityRole="button"
                    onPress={() => setDietaryPrefs({ ...state.dietary, maxMinutes: m })}
                    style={[styles.chip, active && styles.chipActive]}>
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {m ? `≤${m}m` : 'Any'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </Card>
        )}

        <WeeklyPlanner />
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
  navBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 17, fontWeight: '700' },
  content: {
    paddingHorizontal: Spacing.three,
    gap: Spacing.three,
  },
  prefsCard: {
    gap: Spacing.two,
  },
  prefsTitle: { fontSize: 14, fontWeight: '700' },
  prefLabel: { fontSize: 13, fontWeight: '600', alignSelf: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: {
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: '#D8DFD8',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipActive: { backgroundColor: Brand.green900, borderColor: Brand.green900 },
  chipText: { fontSize: 12.5, fontWeight: '600', color: Brand.green700 },
  chipTextActive: { color: '#FFFFFF' },
});
