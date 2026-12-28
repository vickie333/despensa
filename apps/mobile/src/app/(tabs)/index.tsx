import { FlashList } from '@shopify/flash-list';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AccountInvite } from '@/components/account-invite';
import { PantryRow } from '@/components/pantry-row';
import { SyncStatus } from '@/components/sync-status';
import { Button, EmptyState, Screen, Separator, Text } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { buildRows } from '@/domain/pantry-sections';
import { useTheme } from '@/hooks/use-theme';
import { useToday } from '@/hooks/use-today';
import { useAppStore } from '@/state/store';

export default function PantryScreen() {
  const pantry = useAppStore((s) => s.pantry);
  const consume = useAppStore((s) => s.consume);
  const removePantry = useAppStore((s) => s.removePantry);
  const today = useToday();
  const theme = useTheme();

  const rows = useMemo(() => buildRows(pantry, today), [pantry, today]);

  // Stable callbacks so memoized rows don't re-render on every store change.
  const open = useCallback((id: string) => router.push(`/item/${id}`), []);
  const useOne = useCallback(
    (id: string) => {
      void Haptics.selectionAsync();
      void consume(id);
    },
    [consume],
  );
  const remove = useCallback(
    (id: string) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      void removePantry(id);
    },
    [removePantry],
  );

  return (
    <Screen
      title="Pantry"
      right={
        <View style={styles.actions}>
          <Button kind="plain" label="Add" onPress={() => router.push('/add')} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Account"
            testID="account-button"
            onPress={() => router.push('/account')}
            style={styles.accountButton}>
            <SymbolView name={{ ios: 'person.crop.circle', android: 'account_circle' }} size={26} tintColor={theme.accentText} />
          </Pressable>
        </View>
      }>
      <SyncStatus />
      <AccountInvite />
      <FlashList
        data={rows}
        keyExtractor={(row) => (row.type === 'header' ? `h-${row.title}` : row.item.id)}
        getItemType={(row) => row.type}
        renderItem={({ item: row, index }) =>
          row.type === 'header' ? (
            <View style={styles.header}>
              <Text variant="caption" style={styles.headerText}>
                {row.title.toUpperCase()}
              </Text>
            </View>
          ) : (
            <View>
              <PantryRow item={row.item} today={today} onPress={open} onUseOne={useOne} onDelete={remove} />
              {rows[index + 1]?.type === 'item' && <Separator />}
            </View>
          )
        }
        ListEmptyComponent={
          <EmptyState title="Your pantry is empty" body="Add what you have at home to build your shopping list." />
        }
        contentContainerStyle={styles.content}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  accountButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { paddingBottom: Spacing.xl },
  header: { paddingHorizontal: Spacing.md, paddingTop: Spacing.lg, paddingBottom: Spacing.xs },
  headerText: { letterSpacing: 0.5 },
});
