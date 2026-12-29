import type { SQLiteDatabase } from 'expo-sqlite';

import type { PantryItem, ShoppingItem } from '@/domain/types';
import { useAppStore } from '@/state/store';

let mockPantry: PantryItem[] = [];
let mockShopping: ShoppingItem[] = [];
const mockSavePantryItem = jest.fn(async (_db: unknown, item: PantryItem) => {
  mockPantry = [...mockPantry.filter(({ id }) => id !== item.id), item];
});

// eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories must use require
jest.mock('expo-crypto', () => ({ randomUUID: () => require('node:crypto').randomUUID() }));
jest.mock('@/data/database', () => ({
  deletePantryItem: async (_db: unknown, deletedId: string) => {
    mockPantry = mockPantry.filter(({ id }) => id !== deletedId);
  },
  listPantry: async () => mockPantry,
  listShopping: async () => mockShopping,
  outboxCounts: async () => ({ pending: 0, failed: 0 }),
  replaceShopping: async (_db: unknown, _previous: ShoppingItem[], next: ShoppingItem[]) => {
    mockShopping = next;
  },
  savePantryItem: (db: unknown, item: PantryItem) => mockSavePantryItem(db, item),
}));
jest.mock('@/data/account-store', () => ({
  sqliteAccountStore: () => ({
    read: async () => ({ state: 'guest', profile: null, inviteDismissed: true, deletionFailed: false }),
  }),
}));
jest.mock('@/account/google-identity', () => ({ googleIdentity: () => ({}) }));
// The app works without sync, so the store runs without it here.
jest.mock('@/sync/firebase', () => ({
  initFirebase: () => {
    throw new Error('No Firebase in this test');
  },
}));
jest.mock('@modules/power-mode', () => ({ isLowPowerModeEnabled: () => false }));

const listItem = (id: string, checked: boolean): ShoppingItem => ({
  id,
  name: id,
  quantity: 1,
  unit: 'un',
  checked,
  source: 'manual',
  updatedAt: 10,
});

const pantryItem = (id: string, quantity: number): PantryItem => ({
  id,
  name: id,
  category: 'other',
  quantity,
  minQuantity: 0,
  unit: 'un',
  expiresOn: null,
  updatedAt: 10,
});

async function openApp(pantry: PantryItem[], shopping: ShoppingItem[]) {
  mockPantry = pantry;
  mockShopping = shopping;
  await useAppStore.getState().init({} as SQLiteDatabase);
  return useAppStore.getState();
}

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('moving the checked items to the pantry', () => {
  it('keeps on the list an item that a sync checks in the meantime', async () => {
    const { storeChecked } = await openApp([], [listItem('milk', true), listItem('eggs', true), listItem('rice', false)]);
    mockSavePantryItem.mockImplementationOnce(async (_db, item) => {
      mockPantry = [...mockPantry, item];
      mockShopping = mockShopping.map((listed) => ({ ...listed, checked: true }));
      useAppStore.setState({ shopping: mockShopping });
    });

    await storeChecked();

    const { pantry, shopping } = useAppStore.getState();
    expect(pantry.map(({ name }) => name)).toEqual(['milk', 'eggs']);
    expect(shopping).toEqual([expect.objectContaining({ id: 'rice', checked: true })]);
  });

  it('moves them once on a double tap', async () => {
    const { storeChecked } = await openApp([], [listItem('milk', true)]);

    expect(await Promise.all([storeChecked(), storeChecked()])).toEqual([1, 0]);

    expect(useAppStore.getState().pantry).toEqual([expect.objectContaining({ name: 'milk', quantity: 1 })]);
  });
});

describe('restocking from the basket', () => {
  const datedMilk = (quantity: number): PantryItem => ({ ...pantryItem('milk', quantity), expiresOn: '2026-12-20' });

  it('clears the old date when restocking a product with none left', async () => {
    const { storeChecked } = await openApp([datedMilk(0)], [listItem('milk', true)]);

    await storeChecked();

    expect(useAppStore.getState().pantry).toEqual([expect.objectContaining({ quantity: 1, expiresOn: null })]);
  });

  it('keeps the date when there is stock left', async () => {
    const { storeChecked } = await openApp([datedMilk(1)], [listItem('milk', true)]);

    await storeChecked();

    expect(useAppStore.getState().pantry).toEqual([expect.objectContaining({ quantity: 2, expiresOn: '2026-12-20' })]);
  });
});

describe('a second change before the first is saved', () => {
  it('uses two on a double tap', async () => {
    const { consume } = await openApp([pantryItem('milk', 5)], []);

    await Promise.all([consume('milk'), consume('milk')]);

    expect(useAppStore.getState().pantry).toEqual([expect.objectContaining({ quantity: 3 })]);
  });

  it('uses one from the quantity just saved', async () => {
    const { savePantry, consume } = await openApp([pantryItem('milk', 5)], []);

    await Promise.all([savePantry(pantryItem('milk', 2)), consume('milk')]);

    expect(useAppStore.getState().pantry).toEqual([expect.objectContaining({ quantity: 1 })]);
  });

  it('does not bring back an item just deleted', async () => {
    const { removePantry, consume } = await openApp([pantryItem('milk', 5)], []);

    await Promise.all([removePantry('milk'), consume('milk')]);

    expect(useAppStore.getState().pantry).toEqual([]);
  });

  it('adds up fast taps on a stepper', async () => {
    const { adjustPantry } = await openApp([pantryItem('milk', 1)], []);

    await Promise.all([
      adjustPantry('milk', 'quantity', 1),
      adjustPantry('milk', 'quantity', 1),
      adjustPantry('milk', 'quantity', 1),
    ]);

    expect(useAppStore.getState().pantry).toEqual([expect.objectContaining({ quantity: 4 })]);
  });

  it('keeps stepper values between 0 and the limit', async () => {
    const { adjustPantry } = await openApp([pantryItem('salt', 0.3), pantryItem('rice', 100000)], []);
    mockSavePantryItem.mockClear();

    await adjustPantry('salt', 'quantity', -0.5);
    await adjustPantry('rice', 'quantity', 1);

    const quantities = Object.fromEntries(useAppStore.getState().pantry.map(({ id, quantity }) => [id, quantity]));
    expect(quantities).toEqual({ salt: 0, rice: 100000 });
    // Already at the limit: nothing to save.
    expect(mockSavePantryItem).toHaveBeenCalledTimes(1);
  });

  it('adds up two additions of the same product', async () => {
    const { addToList } = await openApp([], []);

    await Promise.all([addToList('Rice', 2, 'kg'), addToList('rice', 2, 'kg')]);

    expect(useAppStore.getState().shopping).toEqual([expect.objectContaining({ name: 'Rice', quantity: 4 })]);
  });

  it('adds a listed product only once', async () => {
    const inBasket = listItem('milk', true);
    const automatic: ShoppingItem = { ...listItem('eggs', false), source: 'auto' };
    // The minimum keeps the automatic entry on the list.
    const { addToListOnce } = await openApp([{ ...pantryItem('eggs', 0), minQuantity: 1 }], [inBasket, automatic]);

    const results = await Promise.all([
      addToListOnce('Rice', 1, 'kg'),
      addToListOnce('rice', 1, 'un'),
      addToListOnce('Milk', 1, 'un'),
      addToListOnce('Eggs', 1, 'un'),
    ]);

    expect(results).toEqual([true, false, false, false]);
    const { shopping } = useAppStore.getState();
    expect(shopping).toHaveLength(3);
    expect(shopping).toContainEqual(inBasket);
    expect(shopping).toContainEqual(expect.objectContaining({ id: 'eggs', quantity: 1, source: 'auto' }));
    expect(shopping).toContainEqual(expect.objectContaining({ name: 'Rice', quantity: 1, unit: 'kg' }));
  });

  it('checks and unchecks on two taps', async () => {
    const { toggleListItem } = await openApp([], [listItem('milk', false)]);

    await Promise.all([toggleListItem('milk'), toggleListItem('milk')]);

    expect(useAppStore.getState().shopping).toEqual([expect.objectContaining({ checked: false })]);
  });

  it('goes on after an edit that fails', async () => {
    const { consume } = await openApp([pantryItem('milk', 5)], []);
    mockSavePantryItem.mockRejectedValueOnce(new Error('disk full'));

    const [failed] = await Promise.allSettled([consume('milk'), consume('milk')]);

    expect(failed.status).toBe('rejected');
    expect(useAppStore.getState().pantry).toEqual([expect.objectContaining({ quantity: 4 })]);
  });
});
