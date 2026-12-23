import { memo, useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Spacing } from '@/constants/theme';
import type { ShoppingItem } from '@/domain/types';
import { useTheme } from '@/hooks/use-theme';

import { Text } from './ui';

interface Props {
  item: ShoppingItem;
  onToggle: (id: string) => void;
}

export const ShoppingRow = memo(function ShoppingRow({ item, onToggle }: Props) {
  const theme = useTheme();
  // The check fill animates on the UI thread; the JS thread only flips the value.
  const progress = useSharedValue(item.checked ? 1 : 0);
  useEffect(() => {
    progress.value = withTiming(item.checked ? 1 : 0, { duration: 160 });
  }, [item.checked, progress]);

  const fill = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ scale: 0.6 + progress.value * 0.4 }],
  }));

  const unit = item.unit === 'un' ? '' : ` ${item.unit}`;

  return (
    <Pressable
      onPress={() => onToggle(item.id)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: item.checked }}
      accessibilityLabel={`${item.name}, ${item.quantity}${unit}`}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.accentSoft }]}>
      <View style={[styles.box, { borderColor: item.checked ? theme.brand : theme.controlBorder }]}>
        <Animated.View style={[styles.fill, { backgroundColor: theme.brand }, fill]} />
      </View>
      <View style={styles.main}>
        <Text
          variant="body"
          color={item.checked ? 'textSecondary' : 'text'}
          style={item.checked && styles.done}
          numberOfLines={1}>
          {item.name}
        </Text>
        {item.source === 'auto' && !item.checked && (
          <Text variant="caption">Running low at home</Text>
        )}
      </View>
      <Text variant="secondary">
        {item.quantity}
        {unit}
      </Text>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
  },
  box: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fill: { width: 12, height: 12, borderRadius: 6 },
  main: { flex: 1, gap: 2 },
  done: { textDecorationLine: 'line-through' },
});
