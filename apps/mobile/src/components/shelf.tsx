import { memo } from 'react';
import {
  type AccessibilityActionEvent,
  FlatList,
  Pressable,
  type StyleProp,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { expiryLabel, isUrgent, shortExpiryLabel } from '@/domain/expiry';
import { amountLabel } from '@/domain/quantity';
import type { PantryItem } from '@/domain/types';
import { useLargeText } from '@/hooks/use-large-text';
import { useTheme } from '@/hooks/use-theme';

import { addFromMenu, type ItemActions, removeFromMenu } from './item-menu';
import { ProductArt } from './product-art';
import { NARROW_COLUMN_MAX_SCALE, Text } from './ui';

const PLANK_HEIGHT = 9;
/** The space between a screen's edge and the first product. */
export const SHELF_INSET = 12;
const ITEMS_PER_SCREEN = 4;
const MIN_COLUMN_WIDTH = 84;

/** What goes under the name when there is no red badge. */
export type ShelfCaption = 'expiry' | 'amount';

/** How tall the products of a shelf stand. */
export interface ShelfSize {
  art: number;
  /** From the top of the row to the plank. */
  height: number;
}

/** The board the products stand on. */
export function Plank({ strong, style }: { strong?: boolean; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.plank,
        { backgroundColor: strong ? theme.shelfStrong : theme.shelf, boxShadow: `0 5px 8px -3px ${theme.shelfShadow}` },
        style,
      ]}
    />
  );
}

/** A row on a plank. The plank stays behind, so the text below it can grow. */
export function Shelf({ height, strong, children }: { height: number; strong?: boolean; children: React.ReactNode }) {
  return (
    <View>
      <Plank strong={strong} style={[styles.behind, { top: height }]} />
      {children}
    </View>
  );
}

/** A product standing above a shelf's plank, with its text below. */
export function ShelfColumn({
  width,
  size,
  art,
  children,
}: {
  width: number;
  size: ShelfSize;
  art: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <View style={{ width }}>
      <View style={[styles.artArea, { height: size.height }]}>{art}</View>
      <View style={styles.text}>{children}</View>
    </View>
  );
}

export function ShelfName({ name }: { name: string }) {
  const isLargeText = useLargeText();
  return (
    <Text
      variant="bodyStrong"
      numberOfLines={isLargeText ? 2 : 1}
      maxFontSizeMultiplier={NARROW_COLUMN_MAX_SCALE}
      style={styles.name}>
      {name}
    </Text>
  );
}

export function Badge({ label }: { label: string }) {
  const theme = useTheme();
  return (
    <View style={[styles.badge, { backgroundColor: theme.danger }]}>
      <Text
        variant="bodyStrong"
        color="onDanger"
        maxFontSizeMultiplier={NARROW_COLUMN_MAX_SCALE}
        style={styles.badgeText}>
        {label}
      </Text>
    </View>
  );
}

export function ShelfNote({ children }: { children: string }) {
  return (
    <Text variant="caption" maxFontSizeMultiplier={NARROW_COLUMN_MAX_SCALE} style={styles.note}>
      {children}
    </Text>
  );
}

function captionFor(item: PantryItem, today: Date, caption: ShelfCaption): string {
  if (caption === 'expiry') return shortExpiryLabel(item, today);
  if (item.minQuantity > 0 && item.quantity < item.minQuantity) return 'Running low';
  return amountLabel(item.quantity, item.unit);
}

function ShelfItemStatus({ item, today, caption }: { item: PantryItem; today: Date; caption: ShelfCaption }) {
  if (item.quantity <= 0) return <ShelfNote>None left</ShelfNote>;
  if (isUrgent(item, today)) return <Badge label={shortExpiryLabel(item, today)} />;
  return <ShelfNote>{captionFor(item, today, caption)}</ShelfNote>;
}

interface ShelfItemProps {
  item: PantryItem;
  today: Date;
  width: number;
  size: ShelfSize;
  caption: ShelfCaption;
  onOpen: (id: string) => void;
  onMenu: (item: PantryItem) => void;
  actions: ItemActions;
}

export const ShelfItem = memo(function ShelfItem(props: ShelfItemProps) {
  const { item, today, width, size, caption, onOpen, onMenu, actions } = props;
  const isNoneLeft = item.quantity <= 0;

  const runAccessibilityAction = ({ nativeEvent }: AccessibilityActionEvent) => {
    if (nativeEvent.actionName === 'use') actions.useOne(item);
    if (nativeEvent.actionName === 'add') void addFromMenu(item, actions);
    if (nativeEvent.actionName === 'delete') removeFromMenu(item, actions);
  };

  return (
    <Pressable
      testID={`pantry-item-${item.name}`}
      onPress={() => onOpen(item.id)}
      onLongPress={() => onMenu(item)}
      accessibilityRole="button"
      accessibilityLabel={`${item.name}, ${amountLabel(item.quantity, item.unit)}, ${expiryLabel(item, today)}`}
      accessibilityHint="Opens the item. Hold for more options."
      accessibilityActions={[
        ...(isNoneLeft ? [] : [{ name: 'use', label: 'Use 1' }]),
        { name: 'add', label: 'Add to list' },
        { name: 'delete', label: 'Delete' },
      ]}
      onAccessibilityAction={runAccessibilityAction}
      style={({ pressed }) => pressed && styles.pressed}>
      <ShelfColumn
        width={width}
        size={size}
        art={
          <View style={isNoneLeft && styles.noneLeft}>
            <ProductArt name={item.name} category={item.category} size={size.art} />
          </View>
        }>
        <ShelfName name={item.name} />
        <ShelfItemStatus item={item} today={today} caption={caption} />
      </ShelfColumn>
    </Pressable>
  );
});

/** Four products across the screen, wider when the text is larger. */
export function useColumnWidth(): number {
  const { width, fontScale } = useWindowDimensions();
  const column = Math.max(MIN_COLUMN_WIDTH, (width - SHELF_INSET * 2) / ITEMS_PER_SCREEN);
  return column * Math.max(1, fontScale);
}

export interface ShelfRowProps extends Omit<ShelfItemProps, 'item' | 'width'> {
  items: PantryItem[];
  strong?: boolean;
}

/** One shelf of the home screen: it scrolls sideways through all its products. */
export function ShelfRow({ items, strong, ...itemProps }: ShelfRowProps) {
  const width = useColumnWidth();
  return (
    <Shelf height={itemProps.size.height} strong={strong}>
      <FlatList
        horizontal
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <ShelfItem item={item} width={width} {...itemProps} />}
        getItemLayout={(_data, index) => ({ length: width, offset: SHELF_INSET + width * index, index })}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      />
    </Shelf>
  );
}

const styles = StyleSheet.create({
  plank: { height: PLANK_HEIGHT, alignSelf: 'stretch' },
  behind: { position: 'absolute', left: 0, right: 0 },
  artArea: { alignItems: 'center', justifyContent: 'flex-end' },
  text: { marginTop: PLANK_HEIGHT * 2, alignItems: 'center', paddingHorizontal: 2, gap: 1 },
  name: { fontSize: 13, lineHeight: 18, textAlign: 'center' },
  note: { lineHeight: 18, textAlign: 'center' },
  badge: { paddingHorizontal: Spacing.sm, borderRadius: Radius.pill },
  badgeText: { fontSize: 11, lineHeight: 18 },
  pressed: { opacity: 0.7 },
  noneLeft: { opacity: 0.4 },
  row: { paddingHorizontal: SHELF_INSET },
});
