import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { CategoryIcon } from '@/components/category-icon';
import { CATEGORY_META } from '@/domain/categories';
import { foodImage } from '@/data/food-images';
import { Radius } from '@/constants/theme';
import type { Category } from '@/domain/types';

export interface FoodThumbProps {
  name: string;
  category: Category;
  size?: number;
  radius?: number;
}

/** Food photo when one is known, otherwise the category icon tile. */
export function FoodThumb({ name, category, size = 44, radius }: FoodThumbProps) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const candidate = foodImage(name);
  const uri = candidate && candidate !== failedUri ? candidate : undefined;

  if (!uri) {
    return <CategoryIcon category={category} size={size} />;
  }
  const isCutout = uri.includes('themealdb.com');
  return (
    <View
      style={[
        styles.wrap,
        {
          width: size,
          height: size,
          borderRadius: radius ?? Radius.sm,
          backgroundColor: CATEGORY_META[category].color,
          padding: isCutout ? 3 : 0,
        },
      ]}>
      <Image
        source={{ uri }}
        style={isCutout ? styles.cutout : StyleSheet.absoluteFill}
        contentFit={isCutout ? 'contain' : 'cover'}
        transition={150}
        onError={() => setFailedUri(uri)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cutout: {
    width: '100%',
    height: '100%',
  },
});
