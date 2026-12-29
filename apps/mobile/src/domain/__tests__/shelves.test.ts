import { matchProduct } from '@/domain/product-catalog';
import { buildShelves, shelfItems, shelfOf, shoppingRows } from '@/domain/shelves';
import type { PantryItem, ShoppingItem } from '@/domain/types';

const today = new Date(2026, 11, 17);

const item = (name: string, changes: Partial<PantryItem> = {}): PantryItem => ({
  id: name,
  name,
  category: 'dairy',
  quantity: 1,
  minQuantity: 0,
  unit: 'un',
  expiresOn: null,
  updatedAt: 0,
  ...changes,
});

const names = (items: PantryItem[]) => items.map(({ name }) => name);

const listItem = (name: string, checked = false): ShoppingItem => ({
  id: name,
  name,
  quantity: 1,
  unit: 'un',
  checked,
  source: 'manual',
  updatedAt: 0,
});

describe('product catalog', () => {
  it('matches names in three languages, by whole words', () => {
    expect(matchProduct('Feijão preto')?.art).toBe('beans');
    expect(matchProduct('Leche')?.art).toBe('milk');
    expect(matchProduct('  Black beans ')?.art).toBe('beans');
    expect(matchProduct('Panela')).toBeNull();
    expect(matchProduct('Eggplant')).toBeNull();
  });
});

describe('shelves', () => {
  it('puts expired and expiring items first on Use soon', () => {
    const shelves = buildShelves(
      [
        item('Later', { expiresOn: '2026-12-21' }),
        item('Three days', { expiresOn: '2026-12-20' }),
        item('Today', { expiresOn: '2026-12-17' }),
        item('Expired', { expiresOn: '2026-12-10' }),
      ],
      today,
    );
    expect(names(shelves.soon)).toEqual(['Expired', 'Today', 'Three days']);
    expect(names(shelves.fresh)).toEqual(['Later']);
  });

  it('moves an item with none left to the end of its shelf', () => {
    const shelves = buildShelves(
      [item('Yogurt', { expiresOn: '2026-12-17', quantity: 0 }), item('Butter'), item('Cream', { expiresOn: '2027-01-01' })],
      today,
    );
    expect(shelves.soon).toEqual([]);
    expect(names(shelves.fresh)).toEqual(['Cream', 'Butter', 'Yogurt']);
  });

  it('keeps an expiring item on its own full shelf too', () => {
    const pantry = [item('Milk', { expiresOn: '2026-12-18' })];
    expect(names(shelfItems(pantry, today, 'soon'))).toEqual(['Milk']);
    expect(names(shelfItems(pantry, today, 'fresh'))).toEqual(['Milk']);
  });

  it('shows everything still to buy, grouped and in rows', () => {
    const rows = shoppingRows(
      [listItem('Foil'), listItem('Greek yogurt'), listItem('Rice'), listItem('Soap'), listItem('Eggs', true)],
      [item('Greek yogurt')],
      3,
    );
    expect(
      rows.map((row) => (row.type === 'header' ? row.title : row.tiles.map(({ item: tile }) => tile.name))),
    ).toEqual(['Fresh and dairy', ['Greek yogurt'], 'Grains and others', ['Foil', 'Rice', 'Soap']]);
  });

  it('shows bought milk on the fresh shelf', () => {
    expect(shelfOf('Milk', 'other')).toBe('fresh');
    expect(shelfOf('Foil', 'other')).toBe('dry');
  });
});
