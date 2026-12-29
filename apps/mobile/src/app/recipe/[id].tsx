import { Stack, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DishArt, ProductArt } from '@/components/product-art';
import {
  Badge,
  Shelf,
  SHELF_INSET,
  ShelfColumn,
  ShelfName,
  ShelfNote,
  useColumnWidth,
} from '@/components/shelf';
import { EmptyState, Text } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { RECIPES } from '@/data/seed';
import { isUrgent, shortExpiryLabel } from '@/domain/expiry';
import { normalizeName } from '@/domain/names';
import { amountLabel } from '@/domain/quantity';
import { missingSentence, suggestRecipes, usablePantry } from '@/domain/recipes';
import type { PantryItem, Recipe } from '@/domain/types';
import { useTheme } from '@/hooks/use-theme';
import { useToday } from '@/hooks/use-today';
import { useAppStore } from '@/state/store';

const INGREDIENT_SIZE = { art: 72, height: 84 };

export default function RecipeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const recipe = RECIPES.find((candidate) => candidate.id === id);
  if (!recipe) return <EmptyState title="Recipe not found" />;
  return <RecipeDetails recipe={recipe} />;
}

function RecipeDetails({ recipe }: { recipe: Recipe }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const today = useToday();
  const pantry = useAppStore((s) => s.pantry);
  const width = useColumnWidth();
  const usable = useMemo(() => usablePantry(pantry, today), [pantry, today]);

  const missing = recipe.ingredients.filter((ingredient) => !usable.has(normalizeName(ingredient)));
  const [suggestion] = suggestRecipes(pantry, [recipe], today, recipe.ingredients.length);
  const isRescue = suggestion !== undefined && suggestion.rescues.length > 0;

  return (
    <>
      <Stack.Screen options={{ headerStyle: { backgroundColor: theme.ground } }} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.md }]}>
        <View style={[styles.dish, { backgroundColor: theme.ground }]}>
          <DishArt recipeId={recipe.id} size={220} />
        </View>
        <View style={styles.section}>
          <Text variant="title" accessibilityRole="header">
            {recipe.title}
          </Text>
          <Text variant="secondary">{`${recipe.minutes} min. ${missingSentence(missing)}`}</Text>
        </View>

        <Shelf height={INGREDIENT_SIZE.height} strong={isRescue}>
          <ScrollView horizontal contentContainerStyle={styles.ingredients}>
            {recipe.ingredients.map((ingredient) => (
              <Ingredient
                key={ingredient}
                name={ingredient}
                item={usable.get(normalizeName(ingredient))}
                today={today}
                width={width}
              />
            ))}
          </ScrollView>
        </Shelf>

        <View style={styles.section}>
          <Text variant="heading" accessibilityRole="header">
            Preparation
          </Text>
          {recipe.steps.map((step, index) => (
            <View key={step} style={styles.step}>
              <Text style={styles.stepNumber}>{`${index + 1}.`}</Text>
              <Text style={styles.stepText}>{step}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </>
  );
}

/** What is at home of one ingredient. */
function IngredientStatus({ item, today }: { item: PantryItem | undefined; today: Date }) {
  if (!item) return <ShelfNote>Missing</ShelfNote>;
  if (isUrgent(item, today)) return <Badge label={shortExpiryLabel(item, today)} />;
  if (item.unit === 'un') return <ShelfNote>{`You have ${item.quantity}`}</ShelfNote>;
  return <ShelfNote>{amountLabel(item.quantity, item.unit)}</ShelfNote>;
}

function Ingredient({
  name,
  item,
  today,
  width,
}: {
  name: string;
  item: PantryItem | undefined;
  today: Date;
  width: number;
}) {
  return (
    <View accessible>
      <ShelfColumn
        width={width}
        size={INGREDIENT_SIZE}
        art={
          <View style={!item && styles.missing}>
            <ProductArt name={name} category={item?.category} size={INGREDIENT_SIZE.art} />
          </View>
        }>
        <ShelfName name={name} />
        <IngredientStatus item={item} today={today} />
      </ShelfColumn>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { gap: Spacing.sm },
  dish: { alignItems: 'center', paddingVertical: Spacing.md },
  section: { paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, gap: Spacing.sm },
  ingredients: { paddingHorizontal: SHELF_INSET },
  missing: { opacity: 0.4 },
  step: { flexDirection: 'row', gap: Spacing.sm },
  stepNumber: { minWidth: 24, textAlign: 'right' },
  stepText: { flex: 1 },
});
