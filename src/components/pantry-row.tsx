import { memo, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';

import { Spacing } from '@/constants/theme';
import { expiryLabel, expiryStatus } from '@/domain/expiry';
import type { PantryItem } from '@/domain/types';
import { useTheme } from '@/hooks/use-theme';

import { Text } from './ui';

export function formatQuantity(item: Pick<PantryItem, 'quantity' | 'minQuantity' | 'unit'>): string {
  const unit = item.unit === 'un' ? '' : ` ${item.unit}`;
  if (item.minQuantity > 0) return `${item.quantity} / ${item.minQuantity}${unit}`;
  return `${item.quantity}${unit}`;
}

interface Props {
  item: PantryItem;
  today: Date;
  onPress: (id: string) => void;
  onUseOne: (id: string) => void;
  onDelete: (id: string) => void;
}

/**
 * Swipe right to use one, swipe left to delete. Actions need a tap after
 * the swipe, so a fast scroll can't delete anything by accident.
 */
export const PantryRow = memo(function PantryRow({ item, today, onPress, onUseOne, onDelete }: Props) {
  const theme = useTheme();
  const swipeable = useRef<SwipeableMethods>(null);
  const status = expiryStatus(item, today);
  const statusColor = { expired: theme.danger, soon: theme.warning, ok: theme.textSecondary, none: theme.textSecondary }[status];
  const lowStock = item.minQuantity > 0 && item.quantity < item.minQuantity;

  const run = (action: (id: string) => void) => () => {
    swipeable.current?.close();
    action(item.id);
  };

  return (
    <ReanimatedSwipeable
      ref={swipeable}
      testID={`pantry-row-${item.name}`}
      friction={2}
      overshootLeft={false}
      overshootRight={false}
      renderLeftActions={() => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Use one ${item.name}`}
          onPress={run(onUseOne)}
          style={[styles.action, { backgroundColor: theme.accent }]}>
          <Text variant="bodyStrong" style={{ color: theme.onAccent }}>
            Use 1
          </Text>
        </Pressable>
      )}
      renderRightActions={() => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Delete ${item.name}`}
          onPress={run(onDelete)}
          style={[styles.action, { backgroundColor: theme.danger }]}>
          <Text variant="bodyStrong" style={{ color: theme.onDanger }}>
            Delete
          </Text>
        </Pressable>
      )}>
      <Pressable
        onPress={() => onPress(item.id)}
        accessibilityRole="button"
        accessibilityHint="Opens the item. Swipe right to use one, left to delete."
        style={({ pressed }) => [styles.row, { backgroundColor: pressed ? theme.accentSoft : theme.background }]}>
        <View style={styles.main}>
          <Text variant="bodyStrong" numberOfLines={1}>
            {item.name}
          </Text>
          <Text variant="caption" style={{ color: statusColor }}>
            {expiryLabel(item, today)}
          </Text>
        </View>
        <Text variant="secondary" color={lowStock ? 'warning' : 'textSecondary'}>
          {formatQuantity(item)}
        </Text>
      </Pressable>
    </ReanimatedSwipeable>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    gap: Spacing.md,
  },
  main: { flex: 1, gap: 2 },
  action: { width: 96, alignItems: 'center', justifyContent: 'center' },
});
