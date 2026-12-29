import { daysUntil, SOON_DAYS } from './expiry';
import { normalizeName } from './names';
import { listAmountFor } from './quantity';
import type { PantryItem, Recipe, Unit } from './types';

export interface RecipeSuggestion {
  recipe: Recipe;
  have: string[];
  missing: string[];
  /** Ingredients that would otherwise expire soon. */
  rescues: string[];
  score: number;
}

/** What can be cooked with, by normalized name: in stock and not expired. */
export function usablePantry(pantry: PantryItem[], today: Date): Map<string, PantryItem> {
  const usable = new Map<string, PantryItem>();
  for (const item of pantry) {
    if (item.quantity <= 0) continue;
    if (item.expiresOn && daysUntil(item.expiresOn, today) < 0) continue;
    usable.set(normalizeName(item.name), item);
  }
  return usable;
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
  const usable = usablePantry(pantry, today);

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

/**
 * What to put on the list for a missing ingredient. A product already at home keeps its unit, so
 * that buying it does not create a second one.
 */
export function ingredientListAmount(ingredient: string, pantry: PantryItem[]): { quantity: number; unit: Unit } {
  const name = normalizeName(ingredient);
  const atHome = pantry.find((item) => normalizeName(item.name) === name);
  if (!atHome) return { quantity: 1, unit: 'un' };
  return { quantity: listAmountFor(atHome.unit), unit: atHome.unit };
}

const listNames = (names: string[]) => names.join(', ').toLowerCase();

/** "10 min, you have everything" or "10 min, needs pasta". */
export function bannerSummary({ recipe, missing }: RecipeSuggestion): string {
  if (missing.length === 0) return `${recipe.minutes} min, you have everything`;
  return `${recipe.minutes} min, needs ${listNames(missing)}`;
}

/** "You have everything." or "Missing pasta." */
export function missingSentence(missing: string[]): string {
  if (missing.length === 0) return 'You have everything.';
  return `Missing ${listNames(missing)}.`;
}

/** Time, what it uses that expires soon, and what is missing. */
export function recipeSummary({ recipe, missing, rescues }: RecipeSuggestion): string {
  const sentences = [`${recipe.minutes} min.`];
  if (rescues.length > 0) sentences.push(`Expiring soon: ${listNames(rescues)}.`);
  sentences.push(missingSentence(missing));
  return sentences.join(' ');
}
