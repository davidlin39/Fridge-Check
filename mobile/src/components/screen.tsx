import { ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type ScrollViewProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** Clears the floating tab bar (bar height + lift + breathing room). */
const TAB_BAR_CLEARANCE = 118;

interface ScreenProps extends Omit<ScrollViewProps, 'children'> {
  children: ReactNode;
  /** Extra header content rendered above the scrollable body. */
  header?: ReactNode;
  scroll?: boolean;
}

/**
 * Shared screen chrome: safe-area padding, themed background, bottom inset
 * clearing the tab bar, and a max content width for wide layouts.
 */
export function Screen({ children, header, scroll = true, ...rest }: ScreenProps) {
  const theme = useTheme();
  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['top']}>
      <View style={styles.frame}>
        {header}
        {scroll ? (
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            {...rest}>
            {children}
          </ScrollView>
        ) : (
          <View style={styles.content}>{children}</View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  frame: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  scroll: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: Spacing.three,
    paddingBottom: TAB_BAR_CLEARANCE,
    gap: Spacing.three,
  },
});
