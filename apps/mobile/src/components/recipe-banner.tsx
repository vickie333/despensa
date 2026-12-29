import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { bannerSummary, type RecipeSuggestion } from '@/domain/recipes';
import { useTheme } from '@/hooks/use-theme';

import { Icon } from './icon';
import { DishArt } from './product-art';
import { Text } from './ui';

/** One recipe in a dark strip that opens it. */
export function RecipeBanner({ suggestion }: { suggestion: RecipeSuggestion }) {
  const theme = useTheme();
  const { recipe } = suggestion;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(`/recipe/${recipe.id}`)}
      style={({ pressed }) => [styles.banner, { backgroundColor: theme.panel, opacity: pressed ? 0.7 : 1 }]}>
      <DishArt recipeId={recipe.id} size={48} />
      <View style={styles.text}>
        <Text variant="bodyStrong" color="onPanel" style={styles.title}>
          {recipe.title}
        </Text>
        <Text variant="caption" color="onPanelSecondary">
          {bannerSummary(suggestion)}
        </Text>
      </View>
      <Icon name={{ ios: 'chevron.right', android: 'chevron_right' }} size={16} tintColor={theme.onPanel} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    marginHorizontal: Spacing.md,
    paddingLeft: 10,
    paddingRight: 14,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.xl,
  },
  text: { flex: 1 },
  title: { fontSize: 14, lineHeight: 20 },
});
