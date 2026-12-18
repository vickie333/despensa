import { normalizeName } from './names';
import type { PantryItem, ShoppingItem, Unit } from './types';

export interface NeededItem {
  name: string;
  quantity: number;
  unit: Unit;
}

/** Staples whose quantity dropped below the minimum, with how much is missing. */
export function neededFromPantry(pantry: PantryItem[]): NeededItem[] {
  return pantry
    .filter((item) => item.minQuantity > 0 && item.quantity < item.minQuantity)
    .map((item) => ({
      name: item.name,
      quantity: round(item.minQuantity - item.quantity),
      unit: item.unit,
    }));
}

/**
 * Merges what the pantry needs into the current list.
 * Manual items are kept as they are; auto items are recalculated so the list
 * never asks to buy something the pantry already has.
 */
export function reconcileShoppingList(
  current: ShoppingItem[],
  needed: NeededItem[],
  createId: () => string,
  now: number,
): ShoppingItem[] {
  const manual = current.filter((item) => item.source === 'manual');
  const manualNames = new Set(manual.map((item) => normalizeName(item.name)));
  const autoByName = new Map(
    current.filter((item) => item.source === 'auto').map((item) => [normalizeName(item.name), item]),
  );

  const auto: ShoppingItem[] = [];
  for (const need of needed) {
    const key = normalizeName(need.name);
    if (manualNames.has(key)) continue;
    const existing = autoByName.get(key);
    if (existing && existing.quantity === need.quantity && existing.unit === need.unit) {
      auto.push(existing);
    } else {
      auto.push({
        id: existing?.id ?? createId(),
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
 * Returns null for an empty line.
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
  if (!(quantity > 0)) return null;
  const pretty = name.trim().charAt(0).toUpperCase() + name.trim().slice(1);
  return { name: pretty, quantity, unit: UNITS[unit?.toLowerCase() ?? 'un'] };
}

/** Plain text of what's still to buy, plus a link that opens the app. */
export function shareText(items: ShoppingItem[], link: string): string {
  const lines = items
    .filter((item) => !item.checked)
    .map((item) => `• ${item.name} — ${item.quantity}${item.unit === 'un' ? '' : ` ${item.unit}`}`);
  return ['Shopping list', ...lines, '', link].join('\n');
}
