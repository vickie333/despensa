import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Spacing } from '@/constants/theme';
import { itemCountLabel } from '@/domain/quantity';
import { categoryAtHome } from '@/domain/shelves';
import type { PantryItem, ShoppingItem } from '@/domain/types';
import { useLargeText } from '@/hooks/use-large-text';
import { useTheme } from '@/hooks/use-theme';

import { ProductArt } from './product-art';
import { CheckMark, shoppingLabel } from './shopping-tile';
import { Button, Text } from './ui';

export const checkedItems = (items: ShoppingItem[]) => items.filter((item) => item.checked);

interface ContentsProps {
  /** The whole list: only its checked items are in the basket. */
  items: ShoppingItem[];
  pantry: PantryItem[];
  onToggle: (id: string) => void;
}

/** The title, the count and the checked items. */
function BasketContents({ items, pantry, onToggle }: ContentsProps) {
  const checked = checkedItems(items);
  return (
    <>
      <View style={styles.header}>
        <Text variant="heading" color="onPanel" accessibilityRole="header">
          In the basket
        </Text>
        <Text variant="caption" color="onPanelSecondary">
          {itemCountLabel(checked.length)}
        </Text>
      </View>
      <ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={styles.items}>
        {checked.map((item) => (
          <Pressable
            key={item.id}
            onPress={() => onToggle(item.id)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: true }}
            accessibilityLabel={shoppingLabel(item)}
            style={({ pressed }) => [styles.item, pressed && styles.pressed]}>
            <ProductArt name={item.name} category={categoryAtHome(item.name, pantry)} size={54} />
            <View style={styles.corner}>
              <CheckMark checked />
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </>
  );
}

/** With very large text the basket scrolls at the end of the list: fixed, it would leave the list no room. */
export function BasketListFooter(props: ContentsProps) {
  const theme = useTheme();
  if (checkedItems(props.items).length === 0) return null;
  return (
    <View style={[styles.listFooter, { backgroundColor: theme.panel }]}>
      <BasketContents {...props} />
    </View>
  );
}

interface PanelProps extends ContentsProps {
  /** Only the button is shown then, so the tiles stay visible. */
  isKeyboardOpen: boolean;
  moving: boolean;
  onMove: () => void;
}

/** What stays fixed under the list. */
export function BasketPanel({ isKeyboardOpen, moving, onMove, ...contents }: PanelProps) {
  const theme = useTheme();
  const isLargeText = useLargeText();
  const count = checkedItems(contents.items).length;
  if (count === 0) return null;
  return (
    // On iOS 26 the tab bar floats over the screen; the bottom inset keeps the button above it.
    // The keyboard covers the tab bar, so no inset is needed while it is open.
    <SafeAreaView edges={isKeyboardOpen ? [] : ['bottom']} style={[styles.panel, { backgroundColor: theme.panel }]}>
      {!isKeyboardOpen && !isLargeText && <BasketContents {...contents} />}
      <Button
        kind="panel"
        label={`Move ${count} to pantry`}
        loading={moving}
        onPress={onMove}
        testID="move-to-pantry"
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  panel: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
    gap: Spacing.sm,
  },
  listFooter: { borderRadius: 28, padding: Spacing.md, gap: Spacing.sm, marginTop: Spacing.sm },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' },
  items: { gap: 14 },
  item: { width: 58, height: 58, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.7 },
  corner: { position: 'absolute', right: 0, bottom: 0 },
});
