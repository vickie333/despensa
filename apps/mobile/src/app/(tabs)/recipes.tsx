import { router } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { DishArt, ProductArt } from '@/components/product-art';
import { Button, EmptyState, Screen, Separator, Text, TOUCH_TARGET } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { RECIPES } from '@/data/seed';
import { normalizeName } from '@/domain/names';
import { ingredientListAmount, recipeSummary, type RecipeSuggestion, suggestRecipes } from '@/domain/recipes';
import { useLargeText } from '@/hooks/use-large-text';
import { useTheme } from '@/hooks/use-theme';
import { useToday } from '@/hooks/use-today';
import { useAppStore } from '@/state/store';

export default function RecipesScreen() {
  const pantry = useAppStore((s) => s.pantry);
  const today = useToday();
  const [first, ...rest] = useMemo(() => suggestRecipes(pantry, RECIPES, today), [pantry, today]);

  return (
    <Screen title="Recipes" subtitle="With what you have, what expires first">
      <ScrollView contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
        {!first && <EmptyState title="No matches yet" body="Add more items to your pantry to get ideas." />}
        {first && <FeaturedRecipe suggestion={first} />}
        {rest.map((suggestion) => (
          <View key={suggestion.recipe.id}>
            <RecipeRow suggestion={suggestion} />
            <Separator />
          </View>
        ))}
      </ScrollView>
    </Screen>
  );
}

const openRecipe = (id: string) => router.push(`/recipe/${id}`);

/** The best suggestion, on a dark card. */
function FeaturedRecipe({ suggestion }: { suggestion: RecipeSuggestion }) {
  const theme = useTheme();
  const isLargeText = useLargeText();
  const { recipe } = suggestion;
  return (
    <View style={[styles.card, { backgroundColor: theme.panel }]}>
      <View style={[styles.cardTop, isLargeText && styles.stacked]}>
        <View style={!isLargeText && styles.flex}>
          <Text variant="title" color="onPanel" accessibilityRole="header" style={styles.cardTitle}>
            {recipe.title}
          </Text>
          <Text variant="secondary" color="onPanelSecondary">
            {recipeSummary(suggestion)}
          </Text>
        </View>
        <DishArt recipeId={recipe.id} size={120} />
      </View>
      <View style={styles.ingredients}>
        {recipe.ingredients.map((ingredient) => (
          <View key={ingredient} style={styles.ingredient}>
            <ProductArt name={ingredient} size={46} />
            <Text variant="caption" color="onPanel" style={styles.centered}>
              {ingredient}
            </Text>
          </View>
        ))}
      </View>
      <AddMissing suggestion={suggestion} color="onPanel" />
      <Button kind="panel" label="See recipe" onPress={() => openRecipe(recipe.id)} />
    </View>
  );
}

function RecipeRow({ suggestion }: { suggestion: RecipeSuggestion }) {
  const isLargeText = useLargeText();
  const { recipe } = suggestion;
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        onPress={() => openRecipe(recipe.id)}
        style={({ pressed }) => [styles.rowContent, isLargeText && styles.stacked, pressed && styles.pressed]}>
        <DishArt recipeId={recipe.id} size={92} />
        <View style={!isLargeText && styles.flex}>
          <Text variant="bodyStrong">{recipe.title}</Text>
          <Text variant="secondary">{recipeSummary(suggestion)}</Text>
        </View>
      </Pressable>
      <View style={!isLargeText && styles.rowActions}>
        <AddMissing suggestion={suggestion} color="accentText" />
      </View>
    </View>
  );
}

/** Puts a missing ingredient on the list, until it is there, in the basket or not. */
function AddMissing({ suggestion, color }: { suggestion: RecipeSuggestion; color: 'onPanel' | 'accentText' }) {
  const theme = useTheme();
  const shopping = useAppStore((s) => s.shopping);
  const pantry = useAppStore((s) => s.pantry);
  const addToListOnce = useAppStore((s) => s.addToListOnce);
  const listed = new Set(shopping.map((item) => normalizeName(item.name)));

  const addIngredient = (name: string) => {
    const { quantity, unit } = ingredientListAmount(name, pantry);
    void addToListOnce(name, quantity, unit);
  };

  return suggestion.missing
    .filter((name) => !listed.has(normalizeName(name)))
    .map((name) => (
      <Pressable
        key={name}
        accessibilityRole="button"
        onPress={() => addIngredient(name)}
        style={({ pressed }) => [styles.addMissing, pressed && styles.pressed]}>
        <Text variant="bodyStrong" style={[styles.addMissingText, { color: theme[color] }]}>
          {`+ Add ${name.toLowerCase()} to the list`}
        </Text>
      </Pressable>
    ));
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.xl },
  flex: { flex: 1 },
  card: { borderRadius: 24, padding: Spacing.md, gap: 14, marginBottom: Spacing.sm },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  cardTitle: { fontSize: 22, lineHeight: 29, marginBottom: 6 },
  ingredients: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: Spacing.sm },
  ingredient: { alignItems: 'center', minWidth: 62, gap: 3 },
  centered: { textAlign: 'center' },
  row: { paddingVertical: 12 },
  rowContent: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  rowActions: { paddingLeft: 106 },
  stacked: { flexDirection: 'column', alignItems: 'stretch' },
  pressed: { opacity: 0.7 },
  addMissing: { minHeight: TOUCH_TARGET, justifyContent: 'center' },
  addMissingText: { fontSize: 14, lineHeight: 20 },
});
