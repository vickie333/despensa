import { daysUntil, SOON_DAYS } from './expiry';
import { normalizeName } from './names';
import type { PantryItem, Recipe } from './types';

export interface RecipeSuggestion {
  recipe: Recipe;
  have: string[];
  missing: string[];
  /** Ingredients that would otherwise expire soon. */
  rescues: string[];
  score: number;
}

/**
 * Ranks recipes by how much of the pantry they use, favouring ones that
 * rescue food about to expire. Expired items are ignored on purpose.
 */
export function suggestRecipes(
  pantry: PantryItem[],
  recipes: Recipe[],
  today: Date,
  maxMissing = 1,
): RecipeSuggestion[] {
  const usable = new Map<string, PantryItem>();
  for (const item of pantry) {
    if (item.quantity <= 0) continue;
    if (item.expiresOn && daysUntil(item.expiresOn, today) < 0) continue;
    usable.set(normalizeName(item.name), item);
  }

  return recipes
    .map((recipe) => {
      const have: string[] = [];
      const missing: string[] = [];
      const rescues: string[] = [];
      for (const ingredient of recipe.ingredients) {
        const item = usable.get(normalizeName(ingredient));
        if (!item) {
          missing.push(ingredient);
          continue;
        }
        have.push(ingredient);
        if (item.expiresOn && daysUntil(item.expiresOn, today) <= SOON_DAYS) rescues.push(ingredient);
      }
      const coverage = have.length / recipe.ingredients.length;
      return { recipe, have, missing, rescues, score: coverage + rescues.length * 0.5 };
    })
    .filter((s) => s.have.length > 0 && s.missing.length <= maxMissing)
    .sort((a, b) => b.score - a.score || a.recipe.minutes - b.recipe.minutes);
}
