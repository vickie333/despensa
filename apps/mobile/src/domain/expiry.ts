import type { PantryItem } from './types';

export type ExpiryStatus = 'expired' | 'soon' | 'ok' | 'none';

const DAY_MS = 24 * 60 * 60 * 1000;
export const SOON_DAYS = 3;
const URGENT_DAYS = 1;

/** Midnight UTC of a YYYY-MM-DD date, so comparisons ignore the time of day. */
function startOfDayUtc(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Whole days from `today` until `expiresOn`. Negative when already expired. */
export function daysUntil(expiresOn: string, today: Date): number {
  return Math.round((startOfDayUtc(expiresOn) - startOfDayUtc(toIsoDate(today))) / DAY_MS);
}

export function expiryStatus(item: Pick<PantryItem, 'expiresOn'>, today: Date): ExpiryStatus {
  if (!item.expiresOn) return 'none';
  const days = daysUntil(item.expiresOn, today);
  if (days < 0) return 'expired';
  if (days <= SOON_DAYS) return 'soon';
  return 'ok';
}

export function expiryLabel(item: Pick<PantryItem, 'expiresOn'>, today: Date): string {
  if (!item.expiresOn) return 'No expiry';
  const days = daysUntil(item.expiresOn, today);
  if (days < -1) return `Expired ${-days} days ago`;
  if (days === -1) return 'Expired yesterday';
  if (days === 0) return 'Expires today';
  if (days === 1) return 'Expires tomorrow';
  return `${days} days left`;
}

/** The few words that fit under a product on a shelf. */
export function shortExpiryLabel(item: Pick<PantryItem, 'expiresOn'>, today: Date): string {
  if (!item.expiresOn) return 'No date';
  const days = daysUntil(item.expiresOn, today);
  if (days < 0) return 'Expired';
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `${days} days`;
}

/** Expired, today or tomorrow: these get a red badge. */
export function isUrgent(item: Pick<PantryItem, 'expiresOn'>, today: Date): boolean {
  if (!item.expiresOn) return false;
  return daysUntil(item.expiresOn, today) <= URGENT_DAYS;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-28" becomes "28 Dec 2026". */
export function formatDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

/** Expiring first, then by name. Items without a date go last. */
export function sortByExpiry(items: PantryItem[]): PantryItem[] {
  return [...items].sort((a, b) => {
    if (a.expiresOn && b.expiresOn && a.expiresOn !== b.expiresOn) {
      return a.expiresOn < b.expiresOn ? -1 : 1;
    }
    if (a.expiresOn && !b.expiresOn) return -1;
    if (!a.expiresOn && b.expiresOn) return 1;
    return a.name.localeCompare(b.name);
  });
}
