/**
 * Demo data. Stores, prices and donation points are invented for the portfolio:
 * there is no public price API for supermarkets in Curitiba.
 */
import { toIsoDate } from '@/domain/expiry';
import type { Category, DonationPoint, GeoPoint, PantryItem, Price, Recipe, Store, Unit } from '@/domain/types';

/** Curitiba city centre, used when location permission is denied. */
export const DEFAULT_LOCATION: GeoPoint = { latitude: -25.4284, longitude: -49.2733 };

type SeedRow = [name: string, category: Category, quantity: number, min: number, unit: Unit, days: number | null];

const PANTRY: SeedRow[] = [
  ['Rice', 'grains', 0.5, 2, 'kg', null],
  ['Black beans', 'grains', 1, 1, 'kg', null],
  ['Pasta', 'grains', 1, 1, 'kg', null],
  ['Coffee', 'pantry', 0.25, 0.5, 'kg', null],
  ['Milk', 'dairy', 1, 3, 'L', 4],
  ['Eggs', 'protein', 4, 12, 'un', 10],
  ['Cheese', 'dairy', 0.3, 0, 'kg', 6],
  ['Yogurt', 'dairy', 2, 0, 'un', -1],
  ['Tomatoes', 'produce', 6, 0, 'un', 2],
  ['Spinach', 'produce', 1, 0, 'un', 1],
  ['Bananas', 'produce', 8, 0, 'un', 5],
  ['Onions', 'produce', 3, 0, 'un', 14],
  ['Bread', 'bakery', 1, 0, 'un', 0],
  ['Chicken breast', 'protein', 0.8, 0, 'kg', 3],
];

export function seedPantry(today: Date, createId: () => string): PantryItem[] {
  const now = today.getTime();
  return PANTRY.map(([name, category, quantity, minQuantity, unit, days]) => {
    let expiresOn: string | null = null;
    if (days !== null) {
      const date = new Date(today);
      date.setDate(date.getDate() + days);
      expiresOn = toIsoDate(date);
    }
    return { id: createId(), name, category, quantity, minQuantity, unit, expiresOn, updatedAt: now };
  });
}

export const STORES: Store[] = [
  { id: 'araucaria', name: 'Mercado Araucária', location: { latitude: -25.4291, longitude: -49.2719 } },
  { id: 'batel', name: 'Super Batel', location: { latitude: -25.442, longitude: -49.289 } },
  { id: 'boqueirao', name: 'Atacado Boqueirão', location: { latitude: -25.505, longitude: -49.239 } },
  { id: 'bairro', name: 'Mercearia do Bairro', location: { latitude: -25.412, longitude: -49.26 } },
];

/** Base price per unit in cents. */
const BASE_PRICES: [product: string, unit: Unit, cents: number][] = [
  ['Rice', 'kg', 649],
  ['Black beans', 'kg', 899],
  ['Pasta', 'kg', 1090],
  ['Coffee', 'kg', 5980],
  ['Milk', 'L', 549],
  ['Eggs', 'un', 89],
  ['Cheese', 'kg', 4990],
  ['Yogurt', 'un', 399],
  ['Tomatoes', 'un', 120],
  ['Spinach', 'un', 450],
  ['Bananas', 'un', 75],
  ['Onions', 'un', 95],
  ['Bread', 'un', 890],
  ['Chicken breast', 'kg', 2290],
];

/** Each store is cheaper on some things: the cheapest basket depends on the list. */
const STORE_FACTORS: Record<string, { factor: number; overrides?: Record<string, number>; lacks?: string[] }> = {
  araucaria: { factor: 1.05, overrides: { Milk: 0.85, Bread: 0.8 } },
  batel: { factor: 1.18, overrides: { Coffee: 0.9 } },
  boqueirao: { factor: 0.9, overrides: { Eggs: 1.1 }, lacks: ['Spinach', 'Bread'] },
  bairro: { factor: 1.1, overrides: { Bananas: 0.8, Tomatoes: 0.8 }, lacks: ['Coffee', 'Chicken breast'] },
};

export const PRICES: Price[] = STORES.flatMap((store) => {
  const { factor, overrides = {}, lacks = [] } = STORE_FACTORS[store.id];
  return BASE_PRICES.filter(([product]) => !lacks.includes(product)).map(([product, unit, cents]) => ({
    storeId: store.id,
    product,
    unit,
    cents: Math.round(cents * factor * (overrides[product] ?? 1)),
  }));
});

export const RECIPES: Recipe[] = [
  {
    id: 'spinach-omelette',
    title: 'Spinach and cheese omelette',
    minutes: 10,
    ingredients: ['Eggs', 'Spinach', 'Cheese', 'Onions'],
    steps: ['Sauté the onion and spinach.', 'Add the beaten eggs and the cheese.', 'Cook until set and fold.'],
  },
  {
    id: 'tomato-pasta',
    title: 'Fresh tomato pasta',
    minutes: 20,
    ingredients: ['Pasta', 'Tomatoes', 'Onions', 'Cheese'],
    steps: ['Cook the pasta.', 'Simmer chopped tomatoes with onion for 10 minutes.', 'Mix and top with cheese.'],
  },
  {
    id: 'rice-beans',
    title: 'Rice and beans',
    minutes: 30,
    ingredients: ['Rice', 'Black beans', 'Onions'],
    steps: ['Cook the rice.', 'Warm the beans with fried onion.', 'Serve together.'],
  },
  {
    id: 'banana-pancakes',
    title: 'Banana pancakes',
    minutes: 15,
    ingredients: ['Bananas', 'Eggs', 'Milk'],
    steps: ['Mash the bananas.', 'Whisk with eggs and a splash of milk.', 'Cook small pancakes on a hot pan.'],
  },
  {
    id: 'chicken-rice',
    title: 'Chicken and tomato rice',
    minutes: 30,
    ingredients: ['Chicken breast', 'Rice', 'Tomatoes', 'Onions'],
    steps: ['Brown the diced chicken.', 'Add onion, tomato and rice.', 'Add water and cook covered for 18 minutes.'],
  },
  {
    id: 'bruschetta',
    title: 'Tomato bruschetta',
    minutes: 10,
    ingredients: ['Bread', 'Tomatoes', 'Cheese'],
    steps: ['Toast the bread.', 'Top with chopped tomato and cheese.', 'Grill for 2 minutes.'],
  },
  {
    id: 'banana-smoothie',
    title: 'Banana smoothie',
    minutes: 5,
    ingredients: ['Bananas', 'Milk', 'Yogurt'],
    steps: ['Blend everything until smooth.'],
  },
];

export const DONATION_POINTS: DonationPoint[] = [
  {
    id: 'banco-centro',
    name: 'Food bank — Centro',
    accepts: ['grains', 'pantry', 'produce'],
    location: { latitude: -25.431, longitude: -49.268 },
  },
  {
    id: 'cozinha-reboucas',
    name: 'Community kitchen — Rebouças',
    accepts: ['produce', 'dairy', 'bakery', 'protein'],
    location: { latitude: -25.443, longitude: -49.262 },
  },
  {
    id: 'paroquia',
    name: 'Parish pantry — São Francisco',
    accepts: ['grains', 'pantry'],
    location: { latitude: -25.425, longitude: -49.276 },
  },
];
