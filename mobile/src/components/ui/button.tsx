import { Ionicons } from '@expo/vector-icons';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { Brand, Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type ButtonVariant = 'primary' | 'soft' | 'outline' | 'ghost' | 'danger';

export interface ButtonProps extends Omit<PressableProps, 'style'> {
  title: string;
  style?: StyleProp<ViewStyle>;
  variant?: ButtonVariant;
  icon?: keyof typeof Ionicons.glyphMap;
  loading?: boolean;
  compact?: boolean;
}

export function Button({
  title,
  variant = 'primary',
  icon,
  loading,
  compact,
  disabled,
  style,
  ...rest
}: ButtonProps) {
  const theme = useTheme();

  const palette = {
    primary: { bg: Brand.green900, fg: '#FFFFFF' },
    soft: { bg: Brand.green100, fg: Brand.green900 },
    outline: { bg: 'transparent', fg: theme.tint },
    ghost: { bg: 'transparent', fg: theme.textSecondary },
    danger: { bg: Brand.redSoft, fg: Brand.red },
  }[variant];

  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.base,
        compact && styles.compact,
        { backgroundColor: palette.bg },
        variant === 'outline' && { borderWidth: 1.5, borderColor: theme.tint },
        (pressed || disabled) && { opacity: pressed ? 0.85 : 0.5 },
        style,
      ]}
      {...rest}>
      {loading ? (
        <ActivityIndicator size="small" color={palette.fg} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={compact ? 15 : 18} color={palette.fg} />}
          <Text style={[styles.label, compact && styles.labelCompact, { color: palette.fg }]}>
            {title}
          </Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: Radius.pill,
    paddingVertical: 14,
    paddingHorizontal: 22,
  },
  compact: {
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  label: {
    fontSize: 16,
    fontWeight: '700',
  },
  labelCompact: {
    fontSize: 13,
    fontWeight: '600',
  },
});
