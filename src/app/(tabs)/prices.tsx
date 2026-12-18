import { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Button, EmptyState, Screen, Text } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { PRICES, STORES } from '@/data/seed';
import { compareStores, formatBRL, type StoreQuote } from '@/domain/prices';
import { useLocation } from '@/hooks/use-location';
import { useTheme } from '@/hooks/use-theme';
import { useAppStore } from '@/state/store';

export default function PricesScreen() {
  const shopping = useAppStore((s) => s.shopping);
  const { point, source, canAskAgain, requestLocation } = useLocation();
  const pending = shopping.filter((item) => !item.checked);
  const quotes = useMemo(() => compareStores(shopping, STORES, PRICES, point), [shopping, point]);
  const best = quotes.find((quote) => quote.missing.length === 0);

  return (
    <Screen title="Compare prices">
      <ScrollView contentContainerStyle={styles.content}>
        <Text variant="secondary">
          {pending.length} {pending.length === 1 ? 'item' : 'items'} on your list ·{' '}
          {source === 'device' ? 'stores within 10 km' : 'distances from Curitiba centre'}
        </Text>
        {source === 'default' && canAskAgain && (
          <Button kind="plain" label="Use my location" onPress={() => void requestLocation()} style={styles.locate} />
        )}

        {pending.length === 0 ? (
          <EmptyState title="Your list is empty" body="Add items to the shopping list to compare stores." />
        ) : quotes.length === 0 ? (
          <EmptyState title="No stores nearby" body="There are no stores in the demo data within 10 km." />
        ) : (
          quotes.map((quote) => (
            <StoreCard key={quote.store.id} quote={quote} best={quote === best} savings={savings(quote, best)} />
          ))
        )}

        <Text variant="caption" style={styles.note}>
          Demo prices for a few invented stores in Curitiba.
        </Text>
      </ScrollView>
    </Screen>
  );
}

function savings(quote: StoreQuote, best: StoreQuote | undefined): number {
  if (!best || quote === best || quote.missing.length > 0) return 0;
  return quote.totalCents - best.totalCents;
}

function StoreCard({ quote, best, savings }: { quote: StoreQuote; best: boolean; savings: number }) {
  const theme = useTheme();
  const detail = best
    ? 'Cheapest for your whole list'
    : quote.missing.length > 0
      ? `Doesn't sell ${quote.missing.join(', ')}`
      : `${formatBRL(savings)} more than the cheapest`;

  return (
    <View
      accessible
      accessibilityLabel={`${quote.store.name}, ${formatBRL(quote.totalCents)}, ${quote.distanceKm.toFixed(1)} kilometres. ${detail}`}
      style={[
        styles.card,
        { backgroundColor: theme.surface, borderColor: best ? theme.brand : theme.border, borderWidth: best ? 1.5 : 1 },
      ]}>
      <View style={styles.cardTop}>
        <Text variant="heading" style={styles.storeName} numberOfLines={1}>
          {quote.store.name}
        </Text>
        <Text variant="heading">{formatBRL(quote.totalCents)}</Text>
      </View>
      <View style={styles.cardTop}>
        <Text variant="caption" color={best ? 'accentText' : 'textSecondary'} style={styles.storeName}>
          {detail}
        </Text>
        <Text variant="caption">{quote.distanceKm.toFixed(1)} km</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.xl, gap: Spacing.sm },
  locate: { alignSelf: 'flex-start' },
  card: { borderRadius: Radius.lg, padding: Spacing.md, gap: Spacing.xs },
  cardTop: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.sm },
  storeName: { flex: 1 },
  note: { marginTop: Spacing.md, textAlign: 'center' },
});
