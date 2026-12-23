import { type ExpiryStatus, expiryStatus, sortByExpiry } from './expiry';
import type { PantryItem } from './types';

export type Row = { type: 'header'; title: string } | { type: 'item'; item: PantryItem };

const SECTIONS: [ExpiryStatus, string][] = [
  ['expired', 'Expired'],
  ['soon', 'Use soon'],
  ['ok', 'Fresh'],
  ['none', 'No expiry date'],
];

/** Flattens sections into one list so FlashList recycles rows of each type separately. */
export function buildRows(pantry: PantryItem[], today: Date): Row[] {
  const sorted = sortByExpiry(pantry);
  return SECTIONS.flatMap(([status, title]) => {
    const items = sorted.filter((item) => expiryStatus(item, today) === status);
    if (items.length === 0) return [];
    return [{ type: 'header' as const, title }, ...items.map((item) => ({ type: 'item' as const, item }))];
  });
}
