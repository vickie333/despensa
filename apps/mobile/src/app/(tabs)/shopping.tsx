import { FlashList } from '@shopify/flash-list';
import * as Haptics from 'expo-haptics';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, Share, StyleSheet, View } from 'react-native';

import { BasketListFooter, BasketPanel, checkedItems } from '@/components/basket-panel';
import { ShoppingTile } from '@/components/shopping-tile';
import { SyncStatus } from '@/components/sync-status';
import { EmptyState, IconButton, Input, Screen, Text } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { type ShoppingGridRow, shoppingRows } from '@/domain/shelves';
import { parseQuickAdd, shareText } from '@/domain/shopping';
import { useKeyboardOpen } from '@/hooks/use-keyboard-open';
import { useGridColumns, useLargeText } from '@/hooks/use-large-text';
import { useAppStore } from '@/state/store';

export default function ShoppingScreen() {
  const shopping = useAppStore((s) => s.shopping);
  const pantry = useAppStore((s) => s.pantry);
  const toggle = useAppStore((s) => s.toggleListItem);
  const addToList = useAppStore((s) => s.addToList);
  const storeChecked = useAppStore((s) => s.storeChecked);
  const [draft, setDraft] = useState('');
  const [moving, setMoving] = useState(false);
  const isKeyboardOpen = useKeyboardOpen();
  const columns = useGridColumns();
  const isLargeText = useLargeText();

  // Deep link: despensa://shopping?add=Milk&qty=2&unit=L
  const params = useLocalSearchParams<{ add?: string; qty?: string; unit?: string }>();
  useEffect(() => {
    if (!params.add) return;
    const parsed = parseQuickAdd(`${params.add} ${params.qty ?? 1} ${params.unit ?? ''}`);
    if (parsed) void addToList(parsed.name, parsed.quantity, parsed.unit);
    router.setParams({ add: undefined, qty: undefined, unit: undefined });
  }, [params.add, params.qty, params.unit, addToList]);

  const rows = useMemo(() => shoppingRows(shopping, pantry, columns), [shopping, pantry, columns]);
  const checked = useMemo(() => checkedItems(shopping), [shopping]);

  const onToggle = useCallback(
    (id: string) => {
      void Haptics.selectionAsync();
      void toggle(id);
    },
    [toggle],
  );

  const submit = () => {
    const parsed = parseQuickAdd(draft);
    if (!parsed) return;
    void addToList(parsed.name, parsed.quantity, parsed.unit);
    setDraft('');
  };

  const moveToPantry = async () => {
    setMoving(true);
    try {
      await storeChecked();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } finally {
      setMoving(false);
    }
  };

  const renderRow = ({ item: row }: { item: ShoppingGridRow }) => {
    if (row.type === 'header') {
      return (
        <Text variant="heading" accessibilityRole="header" style={styles.groupTitle}>
          {row.title}
        </Text>
      );
    }
    return (
      <View style={styles.tiles}>
        {row.tiles.map(({ item, category }) => (
          <ShoppingTile key={item.id} item={item} category={category} onToggle={onToggle} />
        ))}
        {/* Keeps the tiles of a short row as wide as the others. */}
        {Array.from({ length: columns - row.tiles.length }, (_, index) => (
          <View key={index} style={styles.spacer} />
        ))}
      </View>
    );
  };

  return (
    <Screen
      title="Shopping list"
      right={
        <IconButton
          icon={{ ios: 'square.and.arrow.up', android: 'share' }}
          accessibilityLabel="Share"
          disabled={shopping.length === checked.length}
          onPress={() => void Share.share({ message: shareText(shopping, Linking.createURL('/shopping')) })}
        />
      }>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {!isLargeText && <SyncStatus />}
        <Input
          icon={{ ios: 'plus', android: 'add' }}
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={submit}
          placeholder="Add item, e.g. Milk 2 L"
          returnKeyType="done"
          submitBehavior="submit"
          accessibilityLabel="Add item to the shopping list"
          testID="quick-add"
          style={styles.input}
        />
        <FlashList
          style={styles.flex}
          data={rows}
          keyExtractor={(row) => row.key}
          getItemType={(row) => row.type}
          renderItem={renderRow}
          // With very large text the sync bar and the basket scroll with the list, to leave it room.
          ListHeaderComponent={
            isLargeText ? (
              <View style={styles.listSyncStatus}>
                <SyncStatus />
              </View>
            ) : null
          }
          ListFooterComponent={
            isLargeText ? <BasketListFooter items={shopping} pantry={pantry} onToggle={onToggle} /> : null
          }
          ListEmptyComponent={
            shopping.length === 0 ? (
              <EmptyState title="Nothing to buy" body="Items appear here when staples run low at home." />
            ) : (
              <EmptyState title="Everything is in the basket" />
            )
          }
          contentContainerStyle={styles.content}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          // Items reorder when checked or added; anchoring the old first row would scroll the others out of view.
          maintainVisibleContentPosition={{ disabled: true }}
        />
        <BasketPanel
          items={shopping}
          pantry={pantry}
          isKeyboardOpen={isKeyboardOpen}
          moving={moving}
          onToggle={onToggle}
          onMove={() => void moveToPantry()}
        />
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  input: {
    marginHorizontal: Spacing.md,
    marginBottom: Spacing.sm,
  },
  content: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.xl },
  // The sync bar has its own side margins; the list's padding would double them.
  listSyncStatus: { marginHorizontal: -Spacing.md },
  groupTitle: { paddingTop: Spacing.sm, paddingBottom: Spacing.sm },
  tiles: { flexDirection: 'row', gap: Spacing.sm, marginBottom: Spacing.sm },
  // Same side padding as a tile, or a tile in a short row comes out wider.
  spacer: { flex: 1, paddingHorizontal: Spacing.xs },
});
