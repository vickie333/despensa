import type { PantryItem, ShoppingItem } from '@/domain/types';

import type { RemoteDoc } from './types';

export type ApplyAction = 'upsert' | 'delete' | 'skip';

type LocalItem = PantryItem | ShoppingItem;

/** Fixed key order, so two items with the same content always serialize the same way. */
const ITEM_KEYS: readonly (keyof PantryItem | keyof ShoppingItem)[] = [
  'id',
  'name',
  'category',
  'quantity',
  'minQuantity',
  'unit',
  'expiresOn',
  'checked',
  'source',
  'updatedAt',
];

function sameContent(local: LocalItem, remote: LocalItem): boolean {
  const pick = (item: LocalItem) => ITEM_KEYS.map((key) => (item as Partial<PantryItem & ShoppingItem>)[key]);
  return JSON.stringify(pick(local)) === JSON.stringify(pick(remote));
}

/**
 * Decides what a pulled remote doc does to the local row.
 * With no local op waiting, the server holds the last-write-wins winner, so a remote
 * version with the same `updatedAt` as the local one is accepted (`>=`).
 *
 * The `>=` and `<` on `updatedAt` are not a second conflict rule: local rows have no `lastOpId`,
 * and with no local op the server already holds the last-write-wins winner (G2).
 */
export function planApply(local: LocalItem | null, remote: RemoteDoc, hasLocalOp: boolean): ApplyAction {
  if (hasLocalOp) return 'skip';

  if (remote.item === null) {
    if (local === null) return 'skip';
    return remote.updatedAt >= local.updatedAt ? 'delete' : 'skip';
  }

  if (local === null) return 'upsert';
  if (remote.updatedAt < local.updatedAt) return 'skip';
  return sameContent(local, remote.item) ? 'skip' : 'upsert';
}
