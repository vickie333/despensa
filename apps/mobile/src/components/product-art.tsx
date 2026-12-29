import { Image, type ImageSource } from 'expo-image';

import { type ArtId, matchProduct, type ProductMatch } from '@/domain/product-catalog';
import type { Category } from '@/domain/types';

const PRODUCT_ART: Record<ArtId, ImageSource> = {
  spinach: require('../../assets/art/spinach.svg'),
  tomatoes: require('../../assets/art/tomatoes.svg'),
  bananas: require('../../assets/art/bananas.svg'),
  onions: require('../../assets/art/onions.svg'),
  yogurt: require('../../assets/art/yogurt.svg'),
  milk: require('../../assets/art/milk.svg'),
  cheese: require('../../assets/art/cheese.svg'),
  eggs: require('../../assets/art/eggs.svg'),
  chicken: require('../../assets/art/chicken.svg'),
  rice: require('../../assets/art/rice.svg'),
  pasta: require('../../assets/art/pasta.svg'),
  beans: require('../../assets/art/beans.svg'),
  bread: require('../../assets/art/bread.svg'),
  coffee: require('../../assets/art/coffee.svg'),
};

/** What a product without its own drawing shows. */
const CATEGORY_ART: Record<Category, ImageSource> = {
  produce: require('../../assets/art/category-produce.svg'),
  dairy: require('../../assets/art/category-dairy.svg'),
  protein: require('../../assets/art/category-protein.svg'),
  grains: require('../../assets/art/category-grains.svg'),
  bakery: require('../../assets/art/category-bakery.svg'),
  pantry: require('../../assets/art/jar.svg'),
  other: require('../../assets/art/category-other.svg'),
};

/** By recipe id. */
const DISH_ART: Record<string, ImageSource> = {
  'spinach-omelette': require('../../assets/art/dish-omelette.svg'),
  'tomato-pasta': require('../../assets/art/dish-pasta.svg'),
  'rice-beans': require('../../assets/art/dish-rice-beans.svg'),
  'banana-pancakes': require('../../assets/art/dish-pancakes.svg'),
  'chicken-rice': require('../../assets/art/dish-chicken-rice.svg'),
  bruschetta: require('../../assets/art/dish-bruschetta.svg'),
  'banana-smoothie': require('../../assets/art/dish-smoothie.svg'),
};

/** A match of only one word is not trusted over a category that says otherwise. */
const isTrustedMatch = (match: ProductMatch, category: Category) =>
  match.isWholeName || category === 'other' || category === match.category;

export function productArtSource(name: string, category: Category = 'other'): ImageSource {
  const match = matchProduct(name);
  if (match && isTrustedMatch(match, category)) return PRODUCT_ART[match.art];
  return CATEGORY_ART[category];
}

/** Decorative: the name next to it says what it is. */
function Art({ source, size }: { source: ImageSource; size: number }) {
  return <Image source={source} style={{ width: size, height: size }} contentFit="contain" accessible={false} />;
}

export function ProductArt({ name, category, size }: { name: string; category?: Category; size: number }) {
  return <Art source={productArtSource(name, category)} size={size} />;
}

export function DishArt({ recipeId, size }: { recipeId: string; size: number }) {
  return <Art source={DISH_ART[recipeId]} size={size} />;
}
