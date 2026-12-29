import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';

import { IconButton } from './ui';

interface Props {
  /** What the buttons change, for their labels: "quantity" gives "Increase quantity". */
  what: string;
  /** The amount, which a screen reader says on both buttons, also after a step. */
  value: string;
  isAtZero: boolean;
  onDecrease: () => void;
  onIncrease: () => void;
  /** The value, shown between the two buttons. */
  children: ReactNode;
}

export function Stepper({ what, value, isAtZero, onDecrease, onIncrease, children }: Props) {
  return (
    <View style={styles.stepper}>
      <IconButton
        icon={{ ios: 'minus', android: 'remove' }}
        accessibilityLabel={`Decrease ${what}`}
        accessibilityValue={{ text: value }}
        disabled={isAtZero}
        onPress={onDecrease}
      />
      {children}
      <IconButton
        icon={{ ios: 'plus', android: 'add' }}
        accessibilityLabel={`Increase ${what}`}
        accessibilityValue={{ text: value }}
        onPress={onIncrease}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  stepper: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
});
