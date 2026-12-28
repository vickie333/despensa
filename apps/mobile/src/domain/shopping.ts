import { NAME_MAX, QTY_MAX } from '@despensa/shared';

import { autoItemId, normalizeName } from './names';
import type { PantryItem, ShoppingItem, Unit } from './types';

export interface NeededItem {
  name: string;
  quantity: number;
  unit: Unit;
}

/** Two items with the same key are the same product. */
export const nameAndUnitKey = (name: string, unit: Unit) => `${unit}:${normalizeName(name)}`;

/** Caps a quantity at what `firestore.rules` accepts. */
export const capQuantity = (quantity: number) => Math.min(quantity, QTY_MAX);

/**
 * Staples whose stock dropped below the minimum, with how much is missing.
 * Pantry items with the same name and unit (e.g. two cartons with different expiry dates)
 * count as one product: they share a single automatic shopping item.
 */
export function neededFromPantry(pantry: PantryItem[]): NeededItem[] {
  const products = new Map<string, { name: string; unit: Unit; quantity: number; minQuantity: number }>();
  for (const { name, unit, quantity, minQuantity } of pantry) {
    const key = nameAndUnitKey(name, unit);
    const product = products.get(key);
    if (product) {
      product.quantity += quantity;
      product.minQuantity += minQuantity;
    } else {
      products.set(key, { name, unit, quantity, minQuantity });
    }
  }
  return [...products.values()]
    .map(({ name, unit, quantity, minQuantity }) => ({
      name,
      quantity: capQuantity(round(minQuantity - quantity)),
      unit,
    }))
    .filter((need) => need.quantity > 0);
}

/**
 * Merges what the pantry needs into the current list.
 * Manual items are kept as they are; auto items are recalculated so the list
 * never asks to buy something the pantry already has.
 */
export function reconcileShoppingList(
  current: ShoppingItem[],
  needed: NeededItem[],
  now: number,
): ShoppingItem[] {
  const manual = current.filter((item) => item.source === 'manual');
  const manualNames = new Set(manual.map((item) => normalizeName(item.name)));
  const autoByNameAndUnit = new Map(
    current.filter((item) => item.source === 'auto').map((item) => [nameAndUnitKey(item.name, item.unit), item]),
  );

  const auto: ShoppingItem[] = [];
  for (const need of needed) {
    if (manualNames.has(normalizeName(need.name))) continue;
    const existing = autoByNameAndUnit.get(nameAndUnitKey(need.name, need.unit));
    if (existing && existing.quantity === need.quantity) {
      auto.push(existing);
    } else {
      auto.push({
        id: autoItemId(need.name, need.unit),
        name: need.name,
        quantity: need.quantity,
        unit: need.unit,
        checked: existing?.checked ?? false,
        source: 'auto',
        updatedAt: now,
      });
    }
  }

  return [...auto, ...manual];
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

const UNITS: Record<string, Unit> = { un: 'un', kg: 'kg', g: 'g', l: 'L', ml: 'ml' };
const NUMBER = '(\\d+(?:[.,]\\d+)?)';
const UNIT = '(un|kg|g|l|ml)?';

/**
 * Parses a quick-add line: "Milk 2 L", "2 kg rice" or just "Bread" (1 un).
 * Returns null for an empty line or a quantity above QTY_MAX. The name is cut at NAME_MAX.
 */
export function parseQuickAdd(input: string): NeededItem | null {
  const text = input.trim().replace(/\s+/g, ' ');
  if (!text) return null;

  const trailing = text.match(new RegExp(`^(.+?) ${NUMBER} ?${UNIT}$`, 'i'));
  const leading = text.match(new RegExp(`^${NUMBER} ?${UNIT} (.+)$`, 'i'));
  let name = text;
  let amount = '1';
  let unit: string | undefined;
  if (trailing) [, name, amount, unit] = trailing;
  else if (leading) [, amount, unit, name] = leading;

  const quantity = Number(amount.replace(',', '.'));
  if (!(quantity > 0) || quantity > QTY_MAX) return null;
  const pretty = name.trim().charAt(0).toUpperCase() + name.trim().slice(1);
  return { name: pretty.slice(0, NAME_MAX).trim(), quantity, unit: UNITS[unit?.toLowerCase() ?? 'un'] };
}

/** Plain text of what's still to buy, plus a link that opens the app. */
export function shareText(items: ShoppingItem[], link: string): string {
  const lines = items
    .filter((item) => !item.checked)
    .map((item) => `• ${item.name} — ${item.quantity}${item.unit === 'un' ? '' : ` ${item.unit}`}`);
  return ['Shopping list', ...lines, '', link].join('\n');
}
