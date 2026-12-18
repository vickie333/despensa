import { distanceKm } from './geo';
import { normalizeName } from './names';
import type { GeoPoint, Price, ShoppingItem, Store } from './types';

export interface StoreQuote {
  store: Store;
  distanceKm: number;
  /** Total in cents for the items this store sells. */
  totalCents: number;
  /** Items in the list that this store has no price for. */
  missing: string[];
}

/**
 * Prices the unchecked list at every store within `maxKm`.
 * Stores that sell everything come first, then by total, then by distance.
 * Comparing totals is only fair between stores with the same coverage.
 */
export function compareStores(
  list: ShoppingItem[],
  stores: Store[],
  prices: Price[],
  origin: GeoPoint,
  maxKm = 10,
): StoreQuote[] {
  const pending = list.filter((item) => !item.checked);
  const priceIndex = new Map(
    prices.map((p) => [`${p.storeId}|${normalizeName(p.product)}|${p.unit}`, p.cents]),
  );

  return stores
    .map((store) => {
      let totalCents = 0;
      const missing: string[] = [];
      for (const item of pending) {
        const cents = priceIndex.get(`${store.id}|${normalizeName(item.name)}|${item.unit}`);
        if (cents === undefined) missing.push(item.name);
        else totalCents += Math.round(cents * item.quantity);
      }
      return { store, distanceKm: distanceKm(origin, store.location), totalCents, missing };
    })
    .filter((quote) => quote.distanceKm <= maxKm)
    .sort(
      (a, b) =>
        a.missing.length - b.missing.length ||
        a.totalCents - b.totalCents ||
        a.distanceKm - b.distanceKm,
    );
}

export function formatBRL(cents: number): string {
  return `R$ ${(cents / 100).toFixed(2).replace('.', ',')}`;
}
