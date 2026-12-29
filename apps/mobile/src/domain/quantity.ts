import { capQuantity } from './shopping';
import type { PantryItem, Unit } from './types';

/** "2 L", or just "8" when the unit is a count. */
export function amountLabel(quantity: number, unit: Unit): string {
  return unit === 'un' ? `${quantity}` : `${quantity} ${unit}`;
}

/** The quantity against the minimum to keep at home: "0.5 / 2 kg". */
export function formatQuantity(item: Pick<PantryItem, 'quantity' | 'minQuantity' | 'unit'>): string {
  const amount = amountLabel(item.quantity, item.unit);
  if (item.minQuantity <= 0) return amount;
  const unit = item.unit === 'un' ? '' : ` ${item.unit}`;
  return `${item.quantity} / ${item.minQuantity}${unit}`;
}

/** How much one tap on − or + changes a quantity. */
const STEPS: Record<Unit, number> = { un: 1, kg: 0.5, L: 0.5, g: 50, ml: 50 };
export const stepFor = (unit: Unit): number => STEPS[unit];

/** How much "Add to list" asks for. */
const LIST_AMOUNTS: Record<Unit, number> = { un: 1, kg: 1, L: 1, g: 100, ml: 100 };
export const listAmountFor = (unit: Unit): number => LIST_AMOUNTS[unit];

/** A typed quantity, with a comma or a point for decimals. NaN when it is not a number. */
export const parseQuantity = (text: string): number => Number(text.replace(',', '.'));

/** One step on the text of a quantity input. Text that is not a number counts as 0. */
export function stepText(text: string, delta: number): string {
  const typed = parseQuantity(text);
  const current = Number.isFinite(typed) ? typed : 0;
  const next = Math.round((current + delta) * 100) / 100;
  return String(capQuantity(Math.max(0, next)));
}

/** "1 item", "9 items". */
export const itemCountLabel = (count: number): string => (count === 1 ? '1 item' : `${count} items`);
