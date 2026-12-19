import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Badge } from '@/components/ui/badge';
import { Brand, Radius, Spacing } from '@/constants/theme';
import type { Meal } from '@/domain/types';
import { useTheme } from '@/hooks/use-theme';

export interface RecipeInstructionsProps {
  steps: string[];
  source?: Meal['source'];
}

export function RecipeInstructions({ steps, source }: RecipeInstructionsProps) {
  const theme = useTheme();
  const [done, setDone] = useState<Set<number>>(() => new Set());

  if (steps.length === 0) return null;

  const toggle = (index: number) => {
    setDone((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const isAi = source === 'generated';
  const allDone = done.size === steps.length;

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.backgroundElement, borderColor: theme.border },
      ]}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={styles.iconWrap}>
            <Ionicons
              name={isAi ? 'sparkles-outline' : 'book-outline'}
              size={15}
              color={Brand.green900}
            />
          </View>
          <View>
            <Text style={[styles.title, { color: theme.text }]}>Instructions</Text>
            <Text style={[styles.hint, { color: theme.textSecondary }]}>
              Tap a step to check it off
            </Text>
          </View>
        </View>
        <View style={styles.badges}>
          {isAi && <Badge label="AI" tone="green" />}
          <Badge
            label={
              done.size > 0
                ? `${done.size}/${steps.length} done`
                : `${steps.length} step${steps.length === 1 ? '' : 's'}`
            }
            tone={allDone ? 'green' : 'neutral'}
          />
        </View>
      </View>

      <View style={[styles.list, { backgroundColor: theme.card, borderColor: theme.border }]}>
        {steps.map((step, i) => {
          const checked = done.has(i);
          return (
            <Pressable
              key={i}
              accessibilityRole="checkbox"
              accessibilityState={{ checked }}
              onPress={() => toggle(i)}
              style={({ pressed }) => [
                styles.stepRow,
                i > 0 && {
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: theme.border,
                },
                pressed && { opacity: 0.75 },
              ]}>
              <View
                style={[
                  styles.stepNum,
                  checked
                    ? styles.stepNumDone
                    : {
                        backgroundColor: Brand.green100,
                        borderColor: Brand.green300,
                      },
                ]}>
                {checked ? (
                  <Ionicons name="checkmark" size={13} color="#FFFFFF" />
                ) : (
                  <Text style={styles.stepNumText}>{i + 1}</Text>
                )}
              </View>
              <Text
                style={[
                  styles.stepText,
                  { color: checked ? theme.textSecondary : theme.text },
                  checked && styles.stepTextDone,
                ]}>
                {step}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.three,
    gap: Spacing.two + 2,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    flexShrink: 1,
  },
  iconWrap: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: Brand.green100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
  },
  hint: {
    fontSize: 11.5,
  },
  badges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  list: {
    borderRadius: Radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 11,
    paddingHorizontal: 12,
  },
  stepNum: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stepNumDone: {
    backgroundColor: Brand.green900,
    borderColor: Brand.green900,
  },
  stepNumText: {
    fontSize: 12,
    fontWeight: '700',
    color: Brand.green900,
  },
  stepText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 21,
  },
  stepTextDone: {
    textDecorationLine: 'line-through',
    opacity: 0.7,
  },
});
