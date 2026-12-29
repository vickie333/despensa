import { router } from 'expo-router';
import { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { AccountInvite } from '@/components/account-invite';
import { RecipeBanner } from '@/components/recipe-banner';
import { Plank, ShelfRow, type ShelfRowProps } from '@/components/shelf';
import { SyncStatus } from '@/components/sync-status';
import { Button, EmptyState, IconButton, Screen, Text } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { RECIPES } from '@/data/seed';
import { itemCountLabel } from '@/domain/quantity';
import { suggestRecipes } from '@/domain/recipes';
import { buildShelves, SHELF_TITLES, shelfItems, type ShelfId, STORAGE_SHELVES } from '@/domain/shelves';
import { useItemActions } from '@/hooks/use-item-actions';
import { useToday } from '@/hooks/use-today';
import { useAppStore } from '@/state/store';

/** "Use soon" stands taller than the other shelves. */
const SOON_SIZE = { art: 88, height: 108 };
const STORAGE_SIZE = { art: 76, height: 84 };
/** Above this many, "Use soon" no longer fits and gets its "See all". */
const SOON_FITTING_ITEMS = 4;

export default function PantryScreen() {
  const pantry = useAppStore((s) => s.pantry);
  const today = useToday();
  const itemActions = useItemActions();

  const shelves = useMemo(() => buildShelves(pantry, today), [pantry, today]);
  const rescue = useMemo(
    () => suggestRecipes(pantry, RECIPES, today).find((suggestion) => suggestion.rescues.length > 0),
    [pantry, today],
  );

  return (
    <Screen
      title="Pantry"
      right={
        <>
          <IconButton
            icon={{ ios: 'person', android: 'person' }}
            accessibilityLabel="Account"
            testID="account-button"
            onPress={() => router.push('/account')}
          />
          <IconButton
            icon={{ ios: 'plus', android: 'add' }}
            accessibilityLabel="Add item"
            testID="add-item"
            onPress={() => router.push('/add')}
          />
        </>
      }>
      {/* The inset lets the last shelf scroll clear of the tab bar, which floats on iOS 26. */}
      <ScrollView contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
        <SyncStatus />
        {pantry.length === 0 && <EmptyShelves />}
        {shelves.soon.length > 0 && (
          <ShelfGroup
            shelf="soon"
            total={shelves.soon.length}
            items={shelves.soon}
            strong
            size={SOON_SIZE}
            caption="expiry"
            today={today}
            {...itemActions}
          />
        )}
        {rescue && <RecipeBanner suggestion={rescue} />}
        {STORAGE_SHELVES.map(
          (shelf) =>
            shelves[shelf].length > 0 && (
              <ShelfGroup
                key={shelf}
                shelf={shelf}
                total={shelfItems(pantry, today, shelf).length}
                items={shelves[shelf]}
                size={STORAGE_SIZE}
                caption="amount"
                today={today}
                {...itemActions}
              />
            ),
        )}
        <AccountInvite />
      </ScrollView>
    </Screen>
  );
}

/** A shelf with its title. Its full screen also has what stands under "Use soon". */
function ShelfGroup({ shelf, total, ...row }: ShelfRowProps & { shelf: ShelfId; total: number }) {
  const hasSeeAll = shelf !== 'soon' || total > SOON_FITTING_ITEMS;
  return (
    <View style={styles.group}>
      <View style={styles.groupHeader}>
        <Text variant="heading" accessibilityRole="header" style={styles.groupTitle}>
          {SHELF_TITLES[shelf]}
        </Text>
        {hasSeeAll ? (
          <Button kind="plain" label={`See all ${total}`} onPress={() => router.push(`/shelf/${shelf}`)} />
        ) : (
          <Text variant="caption">{itemCountLabel(total)}</Text>
        )}
      </View>
      <ShelfRow {...row} />
    </View>
  );
}

function EmptyShelves() {
  return (
    <View>
      <Plank style={styles.upperPlank} />
      <Plank style={styles.lowerPlank} />
      <EmptyState
        title="Your shelves are empty"
        body="Add what you have at home and you'll see first what expires first.">
        <Button
          icon={{ ios: 'plus', android: 'add' }}
          label="Add item"
          onPress={() => router.push('/add')}
          style={styles.emptyButton}
        />
      </EmptyState>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: Spacing.xl, gap: 14 },
  group: { gap: Spacing.sm },
  groupHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
  },
  groupTitle: { flexShrink: 1 },
  upperPlank: { marginTop: 110 },
  lowerPlank: { marginTop: 100 },
  emptyButton: { alignSelf: 'stretch', marginTop: Spacing.md },
});
