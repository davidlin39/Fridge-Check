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
  const [failed, setFailed] = useState(false);
  const uri = failed ? undefined : foodImage(name);

  if (!uri) {
    return <CategoryIcon category={category} size={size} />;
  }
  return (
    <View
      style={[
        styles.wrap,
        {
          width: size,
          height: size,
          borderRadius: radius ?? Radius.sm,
          backgroundColor: CATEGORY_META[category].color,
        },
      ]}>
      <Image
        source={{ uri }}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        transition={150}
        onError={() => setFailed(true)}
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
});
