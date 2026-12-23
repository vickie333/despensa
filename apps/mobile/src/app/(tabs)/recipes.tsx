import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { EmptyState, Screen, Text } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { DEFAULT_LOCATION, DONATION_POINTS, RECIPES } from '@/data/seed';
import { matchDonationPoints, surplusItems } from '@/domain/donation';
import { suggestRecipes, type RecipeSuggestion } from '@/domain/recipes';
import { useTheme } from '@/hooks/use-theme';
import { useToday } from '@/hooks/use-today';
import { useAppStore } from '@/state/store';

export default function RecipesScreen() {
  const pantry = useAppStore((s) => s.pantry);
  const today = useToday();
  const suggestions = useMemo(() => suggestRecipes(pantry, RECIPES, today), [pantry, today]);
  const donations = useMemo(
    () => matchDonationPoints(surplusItems(pantry, today), DONATION_POINTS, DEFAULT_LOCATION),
    [pantry, today],
  );

  return (
    <Screen title="Use it up">
      <ScrollView contentContainerStyle={styles.content}>
        <Text variant="heading" accessibilityRole="header">
          Cook with what you have
        </Text>
        {suggestions.length === 0 ? (
          <EmptyState title="No matches yet" body="Add more items to your pantry to get ideas." />
        ) : (
          suggestions.map((s) => <RecipeCard key={s.recipe.id} suggestion={s} />)
        )}

        {donations.length > 0 && (
          <>
            <Text variant="heading" accessibilityRole="header" style={styles.section}>
              Donate before it expires
            </Text>
            <Text variant="secondary">
              You have more than you&apos;ll likely use of{' '}
              {[...new Set(donations.flatMap((d) => d.items.map((i) => i.name.toLowerCase())))].join(', ')}.
            </Text>
            {donations.map((d) => (
              <View key={d.point.id} style={styles.donation}>
                <Text variant="bodyStrong">{d.point.name}</Text>
                <Text variant="caption">
                  {d.distanceKm.toFixed(1)} km · takes {d.items.map((i) => i.name.toLowerCase()).join(', ')}
                </Text>
              </View>
            ))}
            <Text variant="caption" style={styles.note}>
              Demo donation points.
            </Text>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

function RecipeCard({ suggestion }: { suggestion: RecipeSuggestion }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const { recipe, missing, rescues } = suggestion;
  const detail = [
    `${recipe.minutes} min`,
    rescues.length > 0 && `uses ${rescues.join(', ').toLowerCase()} before it expires`,
    missing.length > 0 && `needs ${missing.join(', ').toLowerCase()}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Pressable
      onPress={() => setOpen((v) => !v)}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <Text variant="bodyStrong">{recipe.title}</Text>
      <Text variant="caption">{detail}</Text>
      {open && (
        <Animated.View entering={FadeIn.duration(150)} style={styles.steps}>
          {recipe.steps.map((step, i) => (
            <Text key={i} variant="secondary" color="text">
              {i + 1}. {step}
            </Text>
          ))}
        </Animated.View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.xl, gap: Spacing.sm },
  section: { marginTop: Spacing.lg },
  card: { borderRadius: Radius.lg, borderWidth: 1, padding: Spacing.md, gap: Spacing.xs },
  steps: { marginTop: Spacing.sm, gap: Spacing.xs },
  donation: { paddingVertical: Spacing.sm, gap: 2 },
  note: { marginTop: Spacing.md, textAlign: 'center' },
});
