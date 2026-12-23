/** Units an item can be measured in. Shared by the app and, later, the Firestore rules tests. */
export const UNITS = ['un', 'kg', 'g', 'L', 'ml'] as const;
export type Unit = (typeof UNITS)[number];

/** Pantry categories, in display order. */
export const CATEGORIES = ['grains', 'dairy', 'produce', 'protein', 'bakery', 'pantry', 'other'] as const;
export type Category = (typeof CATEGORIES)[number];
