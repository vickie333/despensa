export type Unit = 'un' | 'kg' | 'g' | 'L' | 'ml';

export type Category = 'grains' | 'dairy' | 'produce' | 'protein' | 'bakery' | 'pantry' | 'other';

export interface PantryItem {
  id: string;
  name: string;
  category: Category;
  quantity: number;
  /** Below this quantity the item goes to the shopping list. 0 = not a staple. */
  minQuantity: number;
  unit: Unit;
  /** ISO date (YYYY-MM-DD) or null when the item does not expire. */
  expiresOn: string | null;
  updatedAt: number;
}

export interface ShoppingItem {
  id: string;
  name: string;
  quantity: number;
  unit: Unit;
  checked: boolean;
  /** 'auto' items come from staples running low, 'manual' ones were added by the user. */
  source: 'auto' | 'manual';
  updatedAt: number;
}

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

export interface Store {
  id: string;
  name: string;
  location: GeoPoint;
}

/** Price of one unit of a product at a store, in BRL cents. */
export interface Price {
  storeId: string;
  product: string;
  unit: Unit;
  cents: number;
}

export interface Recipe {
  id: string;
  title: string;
  minutes: number;
  ingredients: string[];
  steps: string[];
}

export interface DonationPoint {
  id: string;
  name: string;
  accepts: Category[];
  location: GeoPoint;
}
