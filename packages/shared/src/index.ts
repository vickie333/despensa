import { z } from 'zod';

/** Units an item can be measured in. Shared by the app and the Firestore rules tests. */
export const UNITS = ['un', 'kg', 'g', 'L', 'ml'] as const;
export type Unit = (typeof UNITS)[number];

/** Pantry categories, in display order. */
export const CATEGORIES = ['grains', 'dairy', 'produce', 'protein', 'bakery', 'pantry', 'other'] as const;
export type Category = (typeof CATEGORIES)[number];

/** Limits enforced by `apps/firebase/firestore.rules`. The item form applies them too. */
export const NAME_MAX = 80;
export const QTY_MAX = 100_000;

const nameSchema = z.string().min(1).max(NAME_MAX);
const quantitySchema = z.number().min(0).max(QTY_MAX);

/** The item fields of a pantry document in Firestore. */
export const pantryFieldsSchema = z.object({
  name: nameSchema,
  category: z.enum(CATEGORIES),
  quantity: quantitySchema,
  minQuantity: quantitySchema,
  unit: z.enum(UNITS),
  expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
});
export type PantryFields = z.infer<typeof pantryFieldsSchema>;

/** The item fields of a shopping document in Firestore. */
export const shoppingFieldsSchema = z.object({
  name: nameSchema,
  quantity: quantitySchema,
  unit: z.enum(UNITS),
  checked: z.boolean(),
  source: z.enum(['auto', 'manual']),
});
export type ShoppingFields = z.infer<typeof shoppingFieldsSchema>;

/** Length of an op id (a UUID). `firestore.rules` checks it with `size() == 36`. */
export const OP_ID_LENGTH = 36;

/** Fields every Firestore document carries, items and tombstones alike. */
export const syncFieldsSchema = z.object({
  updatedAt: z.number().int().positive(),
  lastOpId: z.string().length(OP_ID_LENGTH),
  deleted: z.boolean(),
});
export type SyncFields = z.infer<typeof syncFieldsSchema>;
