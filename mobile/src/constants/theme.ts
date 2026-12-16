/**
 * Fridge Check design tokens — dark green accents, off-white surfaces,
 * rounded cards.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#1C2520',
    background: '#F8FAF7',
    backgroundElement: '#EDF2EE',
    backgroundSelected: '#DCEBDF',
    textSecondary: '#5F6B63',
    card: '#FFFFFF',
    border: '#E4EAE3',
    tint: '#185C45',
  },
  dark: {
    text: '#F0F4F1',
    background: '#101512',
    backgroundElement: '#1C2420',
    backgroundSelected: '#2A3530',
    textSecondary: '#9AA69E',
    card: '#1A211D',
    border: '#2A3530',
    tint: '#8CC9AB',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

/** Brand palette — stable across color schemes. */
export const Brand = {
  green900: '#185C45',
  green700: '#216A51',
  green500: '#2F8A66',
  green300: '#8CC9AB',
  green100: '#DDF2E3',
  cream: '#F8FAF7',
  amber: '#B7791F',
  amberSoft: '#FBF0D9',
  red: '#B3402F',
  redSoft: '#F9E3DE',
  white: '#FFFFFF',
} as const;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const Radius = {
  sm: 10,
  md: 16,
  lg: 24,
  pill: 999,
} as const;

export const MaxContentWidth = 800;
