import { Ionicons } from '@expo/vector-icons';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Brand, MaxContentWidth, Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAppStore } from '@/store/AppContext';

const ICONS: Record<string, { default: keyof typeof Ionicons.glyphMap; selected: keyof typeof Ionicons.glyphMap }> = {
  index: { default: 'home-outline', selected: 'home' },
  fridge: { default: 'cube-outline', selected: 'cube' },
  scan: { default: 'scan', selected: 'scan' },
  meals: { default: 'restaurant-outline', selected: 'restaurant' },
  list: { default: 'cart-outline', selected: 'cart' },
};

/** Floating tab bar with a raised, prominent center Scan button. */
export function TabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const theme = useTheme();
  const { state: app } = useAppStore();
  const unchecked = app.shoppingList.filter((it) => !it.checked).length;

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.wrapper,
        {
          bottom: Math.max(insets.bottom, 10) + 6,
        },
      ]}>
      <View
        style={[
          styles.bar,
          {
            backgroundColor: theme.card,
            borderColor: theme.border,
          },
        ]}>
      {state.routes.map((route, index) => {
        const options = descriptors[route.key].options;
        const label =
          typeof options.tabBarLabel === 'string'
            ? options.tabBarLabel
            : (options.title ?? route.name);
        const focused = state.index === index;
        const icons = ICONS[route.name] ?? { default: 'ellipse-outline', selected: 'ellipse' };

        const onPress = () => {
          const event = emitter.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          });
          if (!focused && !event.defaultPrevented) {
            navigateToTab(route.key);
          }
        };
        const onLongPress = () =>
          emitter.emit({ type: 'tabLongPress', target: route.key });

        if (route.name === 'scan') {
          return (
            <Pressable
              key={route.key}
              accessibilityRole="button"
              accessibilityState={{ selected: focused }}
              accessibilityLabel="Scan"
              onPress={onPress}
              onLongPress={onLongPress}
              style={styles.scanWrap}>
              <View style={[styles.scanBtn, focused && { backgroundColor: Brand.green700 }]}>
                <Ionicons name="scan" size={26} color="#FFFFFF" />
              </View>
            </Pressable>
          );
        }

        return (
          <Pressable
            key={route.key}
            accessibilityRole="button"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
            onPress={onPress}
            onLongPress={onLongPress}
            style={styles.tab}>
            <View>
              <Ionicons
                name={focused ? icons.selected : icons.default}
                size={22}
                color={focused ? Brand.green900 : theme.textSecondary}
              />
              {route.name === 'list' && unchecked > 0 && (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>
                    {unchecked > 9 ? '9+' : unchecked}
                  </Text>
                </View>
              )}
            </View>
            <Text
              numberOfLines={1}
              style={[
                styles.label,
                { color: focused ? Brand.green900 : theme.textSecondary },
              ]}>
              {label}
            </Text>
          </Pressable>
        );
      })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  bar: {
    width: '100%',
    maxWidth: MaxContentWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 8,
    paddingHorizontal: 10,
    shadowColor: '#185C45',
    shadowOpacity: 0.14,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  tab: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  label: {
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  badge: {
    position: 'absolute',
    top: -5,
    right: -10,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: Brand.red,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '700',
  },
  scanWrap: {
    width: 64,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanBtn: {
    width: 56,
    height: 56,
    marginTop: Platform.OS === 'ios' ? -30 : -30,
    borderRadius: 28,
    backgroundColor: Brand.green900,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 4,
    borderColor: Brand.cream,
    shadowColor: Brand.green900,
    shadowOpacity: 0.4,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
});
