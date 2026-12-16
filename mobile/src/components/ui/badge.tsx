import { StyleSheet, Text, View, type ViewProps } from 'react-native';

import { Brand, Radius } from '@/constants/theme';

export type BadgeTone = 'green' | 'amber' | 'red' | 'neutral';

const TONES: Record<BadgeTone, { bg: string; fg: string }> = {
  green: { bg: Brand.green100, fg: Brand.green900 },
  amber: { bg: Brand.amberSoft, fg: Brand.amber },
  red: { bg: Brand.redSoft, fg: Brand.red },
  neutral: { bg: '#EDECE6', fg: '#5C6660' },
};

export interface BadgeProps extends ViewProps {
  label: string;
  tone?: BadgeTone;
}

export function Badge({ label, tone = 'neutral', style, ...rest }: BadgeProps) {
  const colors = TONES[tone];
  return (
    <View style={[styles.badge, { backgroundColor: colors.bg }, style]} {...rest}>
      <Text style={[styles.text, { color: colors.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignSelf: 'flex-start',
  },
  text: {
    fontSize: 12,
    fontWeight: '600',
  },
});
