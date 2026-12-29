import { normalizeName } from './names';
import type { Category } from './types';

/** The products that have their own illustration. */
export type ArtId =
  | 'spinach'
  | 'tomatoes'
  | 'bananas'
  | 'onions'
  | 'yogurt'
  | 'milk'
  | 'cheese'
  | 'eggs'
  | 'chicken'
  | 'rice'
  | 'pasta'
  | 'beans'
  | 'bread'
  | 'coffee';

interface Product {
  art: ArtId;
  category: Category;
}

export interface ProductMatch extends Product {
  /** False when only one word of the name is a known product, as "banana" in "Banana bread". */
  isWholeName: boolean;
}

/** Aliases in English, Spanish and Portuguese, without accents. */
const PRODUCTS: (Product & { aliases: string[] })[] = [
  { art: 'spinach', category: 'produce', aliases: ['spinach', 'espinaca', 'espinacas', 'espinafre', 'espinafres'] },
  { art: 'tomatoes', category: 'produce', aliases: ['tomato', 'tomatoes', 'tomate', 'tomates'] },
  { art: 'bananas', category: 'produce', aliases: ['banana', 'bananas', 'platano', 'platanos'] },
  { art: 'onions', category: 'produce', aliases: ['onion', 'onions', 'cebolla', 'cebollas', 'cebola', 'cebolas'] },
  { art: 'yogurt', category: 'dairy', aliases: ['yogurt', 'yogurts', 'yoghurt', 'yogur', 'yogures', 'iogurte', 'iogurtes'] },
  { art: 'milk', category: 'dairy', aliases: ['milk', 'leche', 'leite'] },
  { art: 'cheese', category: 'dairy', aliases: ['cheese', 'queso', 'quesos', 'queijo', 'queijos'] },
  { art: 'eggs', category: 'protein', aliases: ['egg', 'eggs', 'huevo', 'huevos', 'ovo', 'ovos'] },
  { art: 'chicken', category: 'protein', aliases: ['chicken', 'pollo', 'frango'] },
  { art: 'rice', category: 'grains', aliases: ['rice', 'arroz'] },
  { art: 'pasta', category: 'grains', aliases: ['pasta', 'spaghetti', 'espaguetis', 'macarrao', 'macarrones'] },
  { art: 'beans', category: 'grains', aliases: ['bean', 'beans', 'black beans', 'frijol', 'frijoles', 'feijao'] },
  { art: 'bread', category: 'bakery', aliases: ['bread', 'pan', 'pao'] },
  { art: 'coffee', category: 'pantry', aliases: ['coffee', 'cafe'] },
];

/** Every alias with its product, longest first, so the most specific one wins. */
const ALIASES = PRODUCTS.flatMap(({ aliases, art, category }) =>
  aliases.map((alias) => ({ alias, product: { art, category } })),
).sort((first, second) => second.alias.length - first.alias.length);

/** The known product a name refers to: the whole name, or else a whole word of it. */
export function matchProduct(name: string): ProductMatch | null {
  const normalized = normalizeName(name);
  const wholeName = ALIASES.find(({ alias }) => alias === normalized);
  if (wholeName) return { ...wholeName.product, isWholeName: true };

  const words = ` ${normalized.split(/[^a-z0-9]+/).join(' ')} `;
  const oneWord = ALIASES.find(({ alias }) => words.includes(` ${alias} `));
  return oneWord ? { ...oneWord.product, isWholeName: false } : null;
}
