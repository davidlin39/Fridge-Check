import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { CATEGORY_META } from '@/domain/categories';
import type { Category } from '@/domain/types';

export function CategoryIcon({ category, size = 38 }: { category: Category; size?: number }) {
  const meta = CATEGORY_META[category];
  return (
    <View
      style={[
        styles.circle,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: meta.color },
      ]}>
      <Ionicons
        name={meta.icon as keyof typeof Ionicons.glyphMap}
        size={size * 0.5}
        color={meta.iconColor}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  circle: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
