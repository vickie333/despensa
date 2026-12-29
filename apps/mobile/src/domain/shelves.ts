import { expiryStatus, sortByExpiry } from './expiry';
import { normalizeName } from './names';
import { matchProduct } from './product-catalog';
import type { Category, PantryItem, ShoppingItem } from './types';

export type ShelfId = 'soon' | 'fresh' | 'dry';
type StorageShelfId = Exclude<ShelfId, 'soon'>;

/** The shelves where products are kept; "Use soon" only borrows from them. */
export const STORAGE_SHELVES = ['fresh', 'dry'] as const;

export const SHELF_TITLES: Record<ShelfId, string> = {
  soon: 'Use soon',
  fresh: 'Fresh and dairy',
  dry: 'Grains and others',
};

export const isShelfId = (value: string): value is ShelfId => Object.hasOwn(SHELF_TITLES, value);

const SHELF_BY_CATEGORY: Record<Exclude<Category, 'other'>, StorageShelfId> = {
  produce: 'fresh',
  dairy: 'fresh',
  protein: 'fresh',
  grains: 'dry',
  bakery: 'dry',
  pantry: 'dry',
};

/**
 * Where a product is kept. Items bought through the list are stored as `other`,
 * so for those the name decides: milk must not land among the grains.
 */
export function shelfOf(name: string, category: Category): StorageShelfId {
  const known = category === 'other' ? matchProduct(name)?.category : category;
  if (!known || known === 'other') return 'dry';
  return SHELF_BY_CATEGORY[known];
}

/** In stock, and expired or expiring soon. */
export const isToUseSoon = (item: PantryItem, today: Date) => {
  const status = expiryStatus(item, today);
  return item.quantity > 0 && (status === 'expired' || status === 'soon');
};

const withNoneLeftLast = (items: PantryItem[]) => [
  ...items.filter((item) => item.quantity > 0),
  ...items.filter((item) => item.quantity <= 0),
];

export type Shelves = Record<ShelfId, PantryItem[]>;

/** The three shelves of the home screen, each with what expires first at the start. */
export function buildShelves(pantry: PantryItem[], today: Date): Shelves {
  const soon: PantryItem[] = [];
  const fresh: PantryItem[] = [];
  const dry: PantryItem[] = [];
  const storage = { fresh, dry };
  for (const item of sortByExpiry(pantry)) {
    if (isToUseSoon(item, today)) soon.push(item);
    else storage[shelfOf(item.name, item.category)].push(item);
  }
  return { soon, fresh: withNoneLeftLast(fresh), dry: withNoneLeftLast(dry) };
}

/** Everything on one shelf, including what the home screen shows under "Use soon". */
export function shelfItems(pantry: PantryItem[], today: Date, shelf: ShelfId): PantryItem[] {
  if (shelf === 'soon') return buildShelves(pantry, today).soon;
  return withNoneLeftLast(sortByExpiry(pantry).filter((item) => shelfOf(item.name, item.category) === shelf));
}

/** A list item has no category of its own: it takes the one of the same product at home. */
export function categoryAtHome(name: string, pantry: PantryItem[]): Category {
  const key = normalizeName(name);
  return pantry.find((item) => normalizeName(item.name) === key)?.category ?? 'other';
}

/** Cuts a list into the rows of a grid. */
export function chunk<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let start = 0; start < items.length; start += size) rows.push(items.slice(start, start + size));
  return rows;
}

export type ShoppingGridRow =
  | { type: 'header'; key: string; title: string }
  | { type: 'tiles'; key: string; tiles: { item: ShoppingItem; category: Category }[] };

/** What is still to buy, grouped like the shelves at home. */
export function shoppingRows(items: ShoppingItem[], pantry: PantryItem[], columns: number): ShoppingGridRow[] {
  const tiles = items
    .filter((item) => !item.checked)
    .map((item) => ({ item, category: categoryAtHome(item.name, pantry) }));

  return STORAGE_SHELVES.flatMap((shelf): ShoppingGridRow[] => {
    const group = tiles.filter(({ item, category }) => shelfOf(item.name, category) === shelf);
    if (group.length === 0) return [];
    const header: ShoppingGridRow = { type: 'header', key: shelf, title: SHELF_TITLES[shelf] };
    const rows = chunk(group, columns).map(
      (row): ShoppingGridRow => ({ type: 'tiles', key: row[0].item.id, tiles: row }),
    );
    return [header, ...rows];
  });
}
