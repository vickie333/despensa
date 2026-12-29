import { NAME_MAX, QTY_MAX } from '@despensa/shared';

import { DONATION_POINTS, PRICES, RECIPES, STORES, DEFAULT_LOCATION } from '@/data/seed';
import { matchDonationPoints, surplusItems } from '@/domain/donation';
import { daysUntil, expiryLabel, expiryStatus, sortByExpiry } from '@/domain/expiry';
import { clampName } from '@/domain/clamp';
import { autoItemId, normalizeName } from '@/domain/names';
import { compareStores, formatBRL } from '@/domain/prices';
import { ingredientListAmount, suggestRecipes } from '@/domain/recipes';
import { capQuantity, neededFromPantry, parseQuickAdd, reconcileShoppingList } from '@/domain/shopping';
import type { PantryItem, ShoppingItem } from '@/domain/types';

const today = new Date(2026, 11, 17); // 17 Dec 2026, local time

function item(partial: Partial<PantryItem> & Pick<PantryItem, 'name'>): PantryItem {
  return {
    id: partial.name,
    category: 'other',
    quantity: 1,
    minQuantity: 0,
    unit: 'un',
    expiresOn: null,
    updatedAt: 0,
    ...partial,
  };
}

function listItem(partial: Partial<ShoppingItem> & Pick<ShoppingItem, 'name'>): ShoppingItem {
  return { id: partial.name, quantity: 1, unit: 'un', checked: false, source: 'manual', updatedAt: 0, ...partial };
}

describe('expiry', () => {
  it('counts whole days regardless of the time of day', () => {
    expect(daysUntil('2026-12-17', new Date(2026, 11, 17, 23, 59))).toBe(0);
    expect(daysUntil('2026-12-20', today)).toBe(3);
    expect(daysUntil('2026-12-15', today)).toBe(-2);
  });

  it('classifies and labels', () => {
    expect(expiryStatus({ expiresOn: null }, today)).toBe('none');
    expect(expiryStatus({ expiresOn: '2026-12-16' }, today)).toBe('expired');
    expect(expiryStatus({ expiresOn: '2026-12-20' }, today)).toBe('soon');
    expect(expiryStatus({ expiresOn: '2026-12-21' }, today)).toBe('ok');
    expect(expiryLabel({ expiresOn: '2026-12-17' }, today)).toBe('Expires today');
    expect(expiryLabel({ expiresOn: '2026-12-16' }, today)).toBe('Expired yesterday');
    expect(expiryLabel({ expiresOn: '2026-12-22' }, today)).toBe('5 days left');
  });

  it('sorts soonest first and undated last', () => {
    const sorted = sortByExpiry([
      item({ name: 'Rice' }),
      item({ name: 'Milk', expiresOn: '2026-12-20' }),
      item({ name: 'Bread', expiresOn: '2026-12-18' }),
    ]);
    expect(sorted.map((i) => i.name)).toEqual(['Bread', 'Milk', 'Rice']);
  });
});

describe('shopping list', () => {
  it('asks only for the missing amount of staples', () => {
    const needed = neededFromPantry([
      item({ name: 'Rice', quantity: 0.5, minQuantity: 2, unit: 'kg' }),
      item({ name: 'Beans', quantity: 1, minQuantity: 1, unit: 'kg' }),
      item({ name: 'Tomatoes', quantity: 0, minQuantity: 0 }),
    ]);
    expect(needed).toEqual([{ name: 'Rice', quantity: 1.5, unit: 'kg' }]);
  });

  it('adds up pantry items with the same name and unit', () => {
    const needed = neededFromPantry([
      item({ name: 'Milk', id: 'a', quantity: 1, minQuantity: 2, unit: 'L' }),
      item({ name: 'milk ', id: 'b', quantity: 0, minQuantity: 2, unit: 'L' }),
      item({ name: 'Milk', id: 'c', quantity: 0, minQuantity: 1, unit: 'un' }),
    ]);
    expect(needed).toEqual([
      { name: 'Milk', quantity: 3, unit: 'L' },
      { name: 'Milk', quantity: 1, unit: 'un' },
    ]);

    const first = reconcileShoppingList([], needed, 100);
    expect(new Set(first.map((i) => i.id)).size).toBe(2);
    expect(reconcileShoppingList(first, needed, 200)).toEqual(first);
  });

  it('asks for nothing when another item of the same product covers the minimum', () => {
    const needed = neededFromPantry([
      item({ name: 'Milk', id: 'a', quantity: 1, minQuantity: 2, unit: 'L' }),
      item({ name: 'Milk', id: 'b', quantity: 3, unit: 'L' }),
    ]);
    expect(needed).toEqual([]);
  });

  it('keeps manual items and checks, and drops auto items no longer needed', () => {
    const current = [
      listItem({ name: 'Rice', id: 'r', source: 'auto', quantity: 1, unit: 'kg', checked: true }),
      listItem({ name: 'Coffee', id: 'c', source: 'auto', quantity: 0.25, unit: 'kg' }),
      listItem({ name: 'Feijão', id: 'f', source: 'manual' }),
    ];
    const next = reconcileShoppingList(
      current,
      [
        { name: 'Rice', quantity: 1.5, unit: 'kg' },
        { name: 'feijao', quantity: 1, unit: 'kg' },
        { name: 'Milk', quantity: 2, unit: 'L' },
      ],
      100,
    );
    expect(next.map((i) => [i.id, i.name, i.quantity, i.checked, i.source])).toEqual([
      ['auto-kg%3Arice', 'Rice', 1.5, true, 'auto'],
      ['auto-L%3Amilk', 'Milk', 2, false, 'auto'],
      ['f', 'Feijão', 1, false, 'manual'],
    ]);
  });
});

describe('automatic shopping item ids', () => {
  it('reconcile gives auto items the same id on every device', () => {
    const needed = [{ name: 'Milk', quantity: 2, unit: 'L' as const }];
    const onFirstDevice = reconcileShoppingList([], needed, 100);
    const onSecondDevice = reconcileShoppingList([], needed, 200);
    expect(onFirstDevice[0].id).toBe('auto-L%3Amilk');
    expect(onSecondDevice[0].id).toBe(onFirstDevice[0].id);
  });

  it('builds ids that are valid Firestore document ids, one per normalized name', () => {
    expect(autoItemId('Feijão / Preto', 'kg')).toBe('auto-kg%3Afeijao%20%2F%20preto');
    expect(autoItemId(' FEIJAO ', 'kg')).toBe(autoItemId('feijão', 'kg'));
  });
});

describe('automatic items in different units', () => {
  it('reconcile keeps two auto items for the same name in different units', () => {
    const next = reconcileShoppingList(
      [],
      [
        { name: 'Milk', quantity: 2, unit: 'L' },
        { name: 'Milk', quantity: 3, unit: 'un' },
      ],
      100,
    );
    expect(next).toHaveLength(2);
    expect(new Set(next.map((item) => item.id)).size).toBe(2);
  });
});

describe('limits for legacy rows', () => {
  it('clampName cuts to NAME_MAX and capQuantity to QTY_MAX', () => {
    expect(clampName('a'.repeat(NAME_MAX + 20))).toHaveLength(NAME_MAX);
    expect(clampName('  Rice  ')).toBe('Rice');
    expect(capQuantity(QTY_MAX + 1)).toBe(QTY_MAX);
    expect(capQuantity(5)).toBe(5);
  });
});

describe('price comparison', () => {
  it('puts stores that have everything first, then the cheapest', () => {
    const list = [
      listItem({ name: 'Rice', quantity: 2, unit: 'kg' }),
      listItem({ name: 'Coffee', quantity: 0.5, unit: 'kg' }),
      listItem({ name: 'Bread', checked: true }),
    ];
    const quotes = compareStores(list, STORES, PRICES, DEFAULT_LOCATION, 20);
    const full = quotes.filter((q) => q.missing.length === 0);
    expect(quotes.at(-1)?.missing).toEqual(['Coffee']);
    expect(full.map((q) => q.totalCents)).toEqual([...full.map((q) => q.totalCents)].sort((a, b) => a - b));
    // Checked items are already in the cart and are not priced.
    expect(quotes.every((q) => !q.missing.includes('Bread'))).toBe(true);
  });

  it('drops stores beyond the radius', () => {
    const quotes = compareStores([listItem({ name: 'Rice', unit: 'kg' })], STORES, PRICES, DEFAULT_LOCATION, 3);
    expect(quotes.map((q) => q.store.id)).not.toContain('boqueirao');
  });

  it('formats reais', () => {
    expect(formatBRL(123456)).toBe('R$ 1234,56');
  });
});

describe('recipes and donation', () => {
  const pantry = [
    item({ name: 'Eggs', quantity: 6, expiresOn: '2026-12-27' }),
    item({ name: 'Spinach', expiresOn: '2026-12-18' }),
    item({ name: 'Cheese', unit: 'kg', expiresOn: '2026-12-23' }),
    item({ name: 'Yogurt', expiresOn: '2026-12-16', category: 'dairy' }),
    item({ name: 'Bananas', quantity: 8, expiresOn: '2026-12-22', category: 'produce' }),
    item({ name: 'Milk', unit: 'L', quantity: 0 }),
  ];

  it('prefers recipes that rescue food expiring soon and ignores expired items', () => {
    const suggestions = suggestRecipes(pantry, RECIPES, today);
    expect(suggestions[0].recipe.id).toBe('spinach-omelette');
    expect(suggestions[0].rescues).toEqual(['Spinach']);
    const smoothie = suggestRecipes(pantry, RECIPES, today, 3).find((s) => s.recipe.id === 'banana-smoothie');
    expect(smoothie?.missing).toEqual(['Milk', 'Yogurt']);
  });

  it('suggests donating surplus that will not be used in time', () => {
    const surplus = surplusItems(pantry, today);
    expect(surplus.map((i) => i.name)).toEqual(['Cheese', 'Bananas']);
    const matches = matchDonationPoints(surplus, DONATION_POINTS, DEFAULT_LOCATION);
    expect(matches[0].items.map((i) => i.name)).toEqual(['Bananas']);
  });

  it('matches names without accents or case', () => {
    expect(normalizeName('  Feijão ')).toBe('feijao');
  });
});

describe('quick add', () => {
  it.each([
    ['Milk 2 L', { name: 'Milk', quantity: 2, unit: 'L' }],
    ['2kg rice', { name: 'Rice', quantity: 2, unit: 'kg' }],
    ['bread', { name: 'Bread', quantity: 1, unit: 'un' }],
    ['Eggs 12', { name: 'Eggs', quantity: 12, unit: 'un' }],
    ['Coffee 0,5 kg', { name: 'Coffee', quantity: 0.5, unit: 'kg' }],
  ])('parses "%s"', (input, expected) => {
    expect(parseQuickAdd(input)).toEqual(expected);
  });

  it('rejects empty input and zero amounts', () => {
    expect(parseQuickAdd('   ')).toBeNull();
    expect(parseQuickAdd('Milk 0 L')).toBeNull();
  });

  it('rejects quantities over the limit and cuts long names', () => {
    expect(parseQuickAdd('Rice 200000 kg')).toBeNull();
    expect(parseQuickAdd('Rice 100000 kg')).toEqual({ name: 'Rice', quantity: 100_000, unit: 'kg' });
    expect(parseQuickAdd(`${'a'.repeat(100)} 2 kg`)?.name).toHaveLength(80);
  });
});

describe('adding a missing ingredient', () => {
  it("adds a missing ingredient in the pantry's unit", () => {
    const rice = item({ name: 'Rice', quantity: 0, unit: 'kg' });
    expect(ingredientListAmount('rice', [rice])).toEqual({ quantity: 1, unit: 'kg' });
    expect(ingredientListAmount('rice', [])).toEqual({ quantity: 1, unit: 'un' });
  });
});
