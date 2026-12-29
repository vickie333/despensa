import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { confirmDelete } from '@/components/confirm-delete';
import { headerRightOptions } from '@/components/header-right';
import { Icon } from '@/components/icon';
import { ItemNotFound } from '@/components/item-not-found';
import { ProductArt } from '@/components/product-art';
import { RecipeBanner } from '@/components/recipe-banner';
import { Plank } from '@/components/shelf';
import { Stepper } from '@/components/stepper';
import { Button, HEADER_MAX_SCALE, IconButton, Text } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { RECIPES } from '@/data/seed';
import { expiryLabel, formatDate, isUrgent } from '@/domain/expiry';
import { normalizeName } from '@/domain/names';
import { amountLabel, stepFor } from '@/domain/quantity';
import { suggestRecipes } from '@/domain/recipes';
import { isToUseSoon, SHELF_TITLES, shelfOf } from '@/domain/shelves';
import type { PantryItem } from '@/domain/types';
import { useItemActions } from '@/hooks/use-item-actions';
import { useTheme } from '@/hooks/use-theme';
import { useToday } from '@/hooks/use-today';
import { useAppStore } from '@/state/store';

/** How long the "Add to list" button says what happened. */
const ADD_FEEDBACK_MS = 2000;

type AddResult = 'added' | 'alreadyListed';

const ADD_FEEDBACK: Record<AddResult, { label: string; announcement: string }> = {
  added: { label: 'Added', announcement: 'added to the list' },
  alreadyListed: { label: 'Already listed', announcement: 'is already on the list' },
};

/** Also reachable by deep link: despensa://item/<id> */
export default function ItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const item = useAppStore((s) => s.pantry.find((p) => p.id === id));
  const theme = useTheme();

  if (!item) {
    return (
      <>
        {/* Options stay when the item disappears, so its header buttons and color are undone here. */}
        <Stack.Screen
          options={{
            title: 'Not found',
            headerRight: undefined,
            unstable_headerRightItems: undefined,
            headerStyle: { backgroundColor: theme.background },
          }}
        />
        <ItemNotFound />
      </>
    );
  }

  return <ItemDetails key={item.id} item={item} />;
}

function ItemDetails({ item }: { item: PantryItem }) {
  const theme = useTheme();
  const today = useToday();
  const pantry = useAppStore((s) => s.pantry);
  const adjustPantry = useAppStore((s) => s.adjustPantry);
  const removePantry = useAppStore((s) => s.removePantry);
  const isUseSoon = isToUseSoon(item, today);

  const recipe = useMemo(() => {
    const name = normalizeName(item.name);
    return suggestRecipes(pantry, RECIPES, today).find((suggestion) =>
      suggestion.have.some((ingredient) => normalizeName(ingredient) === name),
    );
  }, [pantry, today, item.name]);

  const askToDelete = () =>
    confirmDelete(item.name, () => {
      router.back();
      void removePantry(item.id);
    });

  const edit = () => router.push(`/edit/${item.id}`);
  const step = stepFor(item.unit);

  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          title: '',
          headerStyle: { backgroundColor: theme.ground },
          ...headerRightOptions(
            <View style={styles.headerButtons}>
              <Button
                kind="plain"
                label="Edit"
                labelColor="onGround"
                maxFontSizeMultiplier={HEADER_MAX_SCALE}
                onPress={edit}
                style={styles.editButton}
              />
              <IconButton
                icon={{ ios: 'trash', android: 'delete' }}
                accessibilityLabel="Delete"
                color="danger"
                background="surface"
                onPress={askToDelete}
              />
            </View>,
          ),
        }}
      />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.art, { backgroundColor: theme.ground }]}>
          <ProductArt name={item.name} category={item.category} size={190} />
        </View>
        <Plank strong={isUseSoon} />

        <View style={styles.titleRow}>
          <Text variant="title" accessibilityRole="header" style={styles.title}>
            {item.name}
          </Text>
          <View style={[styles.badge, { backgroundColor: isUrgent(item, today) ? theme.danger : theme.field }]}>
            <Text variant="secondary" color={isUrgent(item, today) ? 'onDanger' : 'text'}>
              {expiryLabel(item, today)}
            </Text>
          </View>
        </View>

        <View style={styles.rows}>
          <DetailRow label="I have">
            <Stepper
              what="quantity"
              value={amountLabel(item.quantity, item.unit)}
              isAtZero={item.quantity <= 0}
              onDecrease={() => void adjustPantry(item.id, 'quantity', -step)}
              onIncrease={() => void adjustPantry(item.id, 'quantity', step)}>
              <Text variant="bodyStrong" style={styles.amount} testID="item-amount">
                {amountLabel(item.quantity, item.unit)}
              </Text>
            </Stepper>
          </DetailRow>
          <DetailRow label="Keep at least">
            <Stepper
              what="minimum"
              value={amountLabel(item.minQuantity, item.unit)}
              isAtZero={item.minQuantity <= 0}
              onDecrease={() => void adjustPantry(item.id, 'minQuantity', -step)}
              onIncrease={() => void adjustPantry(item.id, 'minQuantity', step)}>
              <Text variant="bodyStrong" style={styles.amount}>
                {amountLabel(item.minQuantity, item.unit)}
              </Text>
            </Stepper>
          </DetailRow>
          <LinkRow label="Expires on" value={item.expiresOn ? formatDate(item.expiresOn) : 'No date'} onPress={edit} />
          <LinkRow label="Shelf" value={SHELF_TITLES[shelfOf(item.name, item.category)]} onPress={edit} />
        </View>

        {recipe && <RecipeBanner suggestion={recipe} />}
      </ScrollView>
      <ItemActionsBar item={item} />
    </View>
  );
}

function ItemActionsBar({ item }: { item: PantryItem }) {
  const { actions } = useItemActions();
  const [addResult, setAddResult] = useState<AddResult | null>(null);

  useEffect(() => {
    if (!addResult) return;
    const timeout = setTimeout(() => setAddResult(null), ADD_FEEDBACK_MS);
    return () => clearTimeout(timeout);
  }, [addResult]);

  const add = async () => {
    const result: AddResult = (await actions.addToList(item)) ? 'added' : 'alreadyListed';
    setAddResult(result);
    AccessibilityInfo.announceForAccessibility(`${item.name} ${ADD_FEEDBACK[result].announcement}`);
  };

  return (
    <SafeAreaView edges={['bottom']} style={styles.bar}>
      <Button
        kind="secondary"
        icon={{ ios: 'cart', android: 'shopping_cart' }}
        label={addResult ? ADD_FEEDBACK[addResult].label : 'Add to list'}
        onPress={() => void add()}
        style={styles.barButton}
      />
      <Button
        label="Use 1"
        disabled={item.quantity <= 0}
        onPress={() => actions.useOne(item)}
        style={styles.barButton}
      />
    </SafeAreaView>
  );
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <View style={[styles.row, { borderBottomColor: theme.border }]}>
      <Text style={styles.rowLabel}>{label}</Text>
      {children}
    </View>
  );
}

/** A value that is changed in the edit form. */
function LinkRow({ label, value, onPress }: { label: string; value: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${value}`} onPress={onPress}>
      <DetailRow label={label}>
        <Text color="textSecondary" style={styles.rowValue}>
          {value}
        </Text>
        <Icon name={{ ios: 'chevron.right', android: 'chevron_right' }} size={14} tintColor={theme.textSecondary} />
      </DetailRow>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  headerButtons: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  editButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.sm },
  content: { paddingBottom: Spacing.md },
  art: { alignItems: 'center', paddingTop: Spacing.md },
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.lg,
  },
  // No flexShrink: a name that does not fit beside the badge would break inside a word, not wrap.
  title: { flexGrow: 1 },
  badge: { paddingHorizontal: 12, paddingVertical: 3, borderRadius: Radius.card },
  rows: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, paddingBottom: Spacing.sm },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    alignContent: 'center',
    gap: Spacing.sm,
    minHeight: 56,
    paddingVertical: Spacing.xs,
    borderBottomWidth: 1,
  },
  rowLabel: { flexGrow: 1 },
  rowValue: { flexShrink: 1 },
  amount: { minWidth: 52, textAlign: 'center' },
  bar: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: Spacing.md, paddingBottom: Spacing.sm },
  barButton: { flexGrow: 1 },
});
