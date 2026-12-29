import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { amountLabel } from '@/domain/quantity';
import type { Category, ShoppingItem } from '@/domain/types';
import { useLargeText } from '@/hooks/use-large-text';
import { useTheme } from '@/hooks/use-theme';

import { Icon } from './icon';
import { ProductArt } from './product-art';
import { NARROW_COLUMN_MAX_SCALE, Text } from './ui';

export const shoppingLabel = (item: ShoppingItem) => `${item.name}, ${amountLabel(item.quantity, item.unit)}`;

/** The round mark of a checkbox: an empty ring, or filled with a check. */
export function CheckMark({ checked }: { checked: boolean }) {
  const theme = useTheme();
  const color = checked ? theme.accent : theme.controlBorder;
  return (
    <View style={[styles.mark, { borderColor: color, backgroundColor: checked ? color : 'transparent' }]}>
      {checked && <Icon name={{ ios: 'checkmark', android: 'check' }} size={12} tintColor={theme.onAccent} />}
    </View>
  );
}

function TileCaption({ children }: { children: string }) {
  return (
    <Text variant="caption" maxFontSizeMultiplier={NARROW_COLUMN_MAX_SCALE} style={styles.caption}>
      {children}
    </Text>
  );
}

interface Props {
  item: ShoppingItem;
  category: Category;
  onToggle: (id: string) => void;
}

export const ShoppingTile = memo(function ShoppingTile({ item, category, onToggle }: Props) {
  const theme = useTheme();
  const isRunningLow = item.source === 'auto' && !item.checked;
  const isLargeText = useLargeText();
  return (
    <Pressable
      onPress={() => onToggle(item.id)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: item.checked }}
      accessibilityLabel={shoppingLabel(item)}
      style={({ pressed }) => [styles.tile, { backgroundColor: pressed ? theme.accentSoft : theme.surface }]}>
      <ProductArt name={item.name} category={category} size={60} />
      <Text
        variant="bodyStrong"
        numberOfLines={isLargeText ? 2 : 1}
        maxFontSizeMultiplier={NARROW_COLUMN_MAX_SCALE}
        style={styles.name}>
        {item.name}
      </Text>
      <TileCaption>{amountLabel(item.quantity, item.unit)}</TileCaption>
      {isRunningLow && <TileCaption>Running low</TileCaption>}
      <View style={styles.corner}>
        <CheckMark checked={item.checked} />
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  tile: {
    flex: 1,
    minHeight: 122,
    borderRadius: Radius.xl,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingHorizontal: Spacing.xs,
    paddingTop: Spacing.md,
    paddingBottom: 9,
  },
  name: { fontSize: 13, lineHeight: 18, marginTop: 5, textAlign: 'center' },
  caption: { textAlign: 'center' },
  corner: { position: 'absolute', top: 9, right: 9 },
  mark: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
