import { daysUntil } from './expiry';
import { distanceKm } from './geo';
import type { DonationPoint, GeoPoint, PantryItem } from './types';

/** How many days before expiry an item is still worth donating. */
const DONATE_WINDOW_DAYS = 7;
/** Minimum days left so the donation point has time to hand it out. */
const MIN_DAYS_LEFT = 2;

/**
 * Items the household is unlikely to use in time: more than the staple
 * minimum (or anything, if not a staple) and expiring within a week.
 */
export function surplusItems(pantry: PantryItem[], today: Date): PantryItem[] {
  return pantry.filter((item) => {
    if (!item.expiresOn || item.quantity <= 0) return false;
    const days = daysUntil(item.expiresOn, today);
    if (days < MIN_DAYS_LEFT || days > DONATE_WINDOW_DAYS) return false;
    return item.quantity > item.minQuantity;
  });
}

export interface DonationMatch {
  point: DonationPoint;
  distanceKm: number;
  items: PantryItem[];
}

export function matchDonationPoints(
  surplus: PantryItem[],
  points: DonationPoint[],
  origin: GeoPoint,
): DonationMatch[] {
  return points
    .map((point) => ({
      point,
      distanceKm: distanceKm(origin, point.location),
      items: surplus.filter((item) => point.accepts.includes(item.category)),
    }))
    .filter((match) => match.items.length > 0)
    .sort((a, b) => b.items.length - a.items.length || a.distanceKm - b.distanceKm);
}
