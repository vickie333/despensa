import { FlashList } from '@shopify/flash-list';
import * as Haptics from 'expo-haptics';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Share, StyleSheet, TextInput, View } from 'react-native';

import { ShoppingRow } from '@/components/shopping-row';
import { SyncStatus } from '@/components/sync-status';
import { Button, EmptyState, Screen, Separator, Text } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { parseQuickAdd, shareText } from '@/domain/shopping';
import { useTheme } from '@/hooks/use-theme';
import { useAppStore } from '@/state/store';

export default function ShoppingScreen() {
  const theme = useTheme();
  const shopping = useAppStore((s) => s.shopping);
  const toggle = useAppStore((s) => s.toggleListItem);
  const addToList = useAppStore((s) => s.addToList);
  const storeChecked = useAppStore((s) => s.storeChecked);
  const [draft, setDraft] = useState('');
  const [moving, setMoving] = useState(false);

  // Deep link: despensa://shopping?add=Milk&qty=2&unit=L
  const params = useLocalSearchParams<{ add?: string; qty?: string; unit?: string }>();
  useEffect(() => {
    if (!params.add) return;
    const parsed = parseQuickAdd(`${params.add} ${params.qty ?? 1} ${params.unit ?? ''}`);
    if (parsed) void addToList(parsed.name, parsed.quantity, parsed.unit);
    router.setParams({ add: undefined, qty: undefined, unit: undefined });
  }, [params.add, params.qty, params.unit, addToList]);

  const checkedCount = shopping.filter((item) => item.checked).length;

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

  return (
    <Screen
      title="Shopping list"
      right={
        <Button
          kind="plain"
          label="Share"
          disabled={shopping.length === checkedCount}
          onPress={() => void Share.share({ message: shareText(shopping, Linking.createURL('/prices')) })}
        />
      }>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <SyncStatus />
        <TextInput
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={submit}
          placeholder="Add item, e.g. Milk 2 L"
          placeholderTextColor={theme.textSecondary}
          returnKeyType="done"
          submitBehavior="submit"
          accessibilityLabel="Add item to the shopping list"
          testID="quick-add"
          style={[styles.input, { backgroundColor: theme.surface, color: theme.text }]}
        />
        <FlashList
          data={shopping}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <ShoppingRow item={item} onToggle={onToggle} />}
          ItemSeparatorComponent={Separator}
          ListEmptyComponent={
            <EmptyState title="Nothing to buy" body="Items appear here when staples run low at home." />
          }
          keyboardShouldPersistTaps="handled"
        />
        {checkedCount > 0 && (
          <View style={[styles.footer, { borderTopColor: theme.border, backgroundColor: theme.background }]}>
            <Button
              label={`Move ${checkedCount} to pantry`}
              loading={moving}
              onPress={() => void moveToPantry()}
              testID="move-to-pantry"
            />
            <Text variant="caption" style={styles.footerHint}>
              Updates the quantities at home.
            </Text>
          </View>
        )}
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  input: {
    marginHorizontal: Spacing.md,
    marginBottom: Spacing.sm,
    paddingHorizontal: Spacing.md,
    minHeight: 44,
    borderRadius: Radius.md,
    fontSize: 16,
  },
  footer: { padding: Spacing.md, borderTopWidth: StyleSheet.hairlineWidth },
  footerHint: { textAlign: 'center', marginTop: Spacing.xs },
});
