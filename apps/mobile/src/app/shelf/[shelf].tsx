import { FlashList } from '@shopify/flash-list';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { headerRightOptions } from '@/components/header-right';
import { Shelf, SHELF_INSET, ShelfItem } from '@/components/shelf';
import { Button, EmptyState, IconButton, Text } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { chunk, isShelfId, SHELF_TITLES, shelfItems } from '@/domain/shelves';
import { itemCountLabel } from '@/domain/quantity';
import type { PantryItem } from '@/domain/types';
import { useItemActions } from '@/hooks/use-item-actions';
import { useGridColumns } from '@/hooks/use-large-text';
import { useToday } from '@/hooks/use-today';
import { useAppStore } from '@/state/store';

const SIZE = { art: 112, height: 134 };

/** Every product of one shelf, several planks down. */
export default function ShelfScreen() {
  const { shelf } = useLocalSearchParams<{ shelf: string }>();
  const pantry = useAppStore((s) => s.pantry);
  const today = useToday();
  const { actions, onOpen, onMenu } = useItemActions();
  const { width } = useWindowDimensions();
  const columns = useGridColumns();

  const items = useMemo(
    () => (isShelfId(shelf) ? shelfItems(pantry, today, shelf) : []),
    [pantry, today, shelf],
  );
  const rows = useMemo(() => chunk(items, columns), [items, columns]);

  if (!isShelfId(shelf) || items.length === 0) {
    return (
      <EmptyState title="Nothing on this shelf">
        <Button kind="plain" label="Go to pantry" onPress={() => router.dismissTo('/')} />
      </EmptyState>
    );
  }

  const renderRow = ({ item: row }: { item: PantryItem[] }) => (
    <View style={styles.row}>
      <Shelf height={SIZE.height} strong={shelf === 'soon'}>
        <View style={styles.items}>
          {row.map((item) => (
            <ShelfItem
              key={item.id}
              item={item}
              today={today}
              width={(width - SHELF_INSET * 2) / columns}
              size={SIZE}
              caption="expiry"
              onOpen={onOpen}
              onMenu={onMenu}
              actions={actions}
            />
          ))}
        </View>
      </Shelf>
    </View>
  );

  return (
    <>
      <Stack.Screen
        options={headerRightOptions(
          <IconButton
            icon={{ ios: 'plus', android: 'add' }}
            accessibilityLabel="Add item"
            onPress={() => router.push('/add')}
          />,
        )}
      />
      <FlashList
        data={rows}
        keyExtractor={(row) => row[0].id}
        renderItem={renderRow}
        // The rows stay the same when only the date changes, but their labels don't.
        extraData={today}
        contentInsetAdjustmentBehavior="automatic"
        ListHeaderComponent={
          <View style={styles.header}>
            <Text variant="title" accessibilityRole="header">
              {SHELF_TITLES[shelf]}
            </Text>
            <Text variant="secondary">{`${itemCountLabel(items.length)}, what expires first comes first`}</Text>
          </View>
        }
        contentContainerStyle={styles.content}
      />
    </>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.md },
  row: { marginBottom: Spacing.lg },
  items: { flexDirection: 'row', paddingHorizontal: SHELF_INSET },
  content: { paddingBottom: Spacing.xl },
});
