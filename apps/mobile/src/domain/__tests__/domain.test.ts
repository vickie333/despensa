import { DONATION_POINTS, PRICES, RECIPES, STORES, DEFAULT_LOCATION } from '@/data/seed';
import { matchDonationPoints, surplusItems } from '@/domain/donation';
import { daysUntil, expiryLabel, expiryStatus, sortByExpiry } from '@/domain/expiry';
import { normalizeName } from '@/domain/names';
import { compareStores, formatBRL } from '@/domain/prices';
import { suggestRecipes } from '@/domain/recipes';
import { neededFromPantry, parseQuickAdd, reconcileShoppingList } from '@/domain/shopping';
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

  it('keeps manual items, keeps ids and checks, and drops auto items no longer needed', () => {
    let n = 0;
    const createId = () => `new-${++n}`;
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
      createId,
      100,
    );
    expect(next.map((i) => [i.id, i.name, i.quantity, i.checked, i.source])).toEqual([
      ['r', 'Rice', 1.5, true, 'auto'],
      ['new-1', 'Milk', 2, false, 'auto'],
      ['f', 'Feijão', 1, false, 'manual'],
    ]);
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
});
