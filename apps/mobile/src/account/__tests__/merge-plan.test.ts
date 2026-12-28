import { type MergeInput, planMerge } from '@/account/merge-plan';
import type { PantryItem, ShoppingItem } from '@/domain/types';
import type { RemoteDoc } from '@/sync/types';

function pantryItem(id: string, updatedAt: number, overrides: Partial<PantryItem> = {}): PantryItem {
  return {
    id,
    name: 'Milk',
    category: 'dairy',
    quantity: 1,
    minQuantity: 0,
    unit: 'L',
    expiresOn: null,
    updatedAt,
    ...overrides,
  };
}

function shoppingItem(id: string, updatedAt: number, overrides: Partial<ShoppingItem> = {}): ShoppingItem {
  return { id, name: 'Bread', quantity: 1, unit: 'un', checked: false, source: 'manual', updatedAt, ...overrides };
}

function pantryDoc(item: PantryItem, serverUpdatedAtMs = item.updatedAt): RemoteDoc {
  return {
    entity: 'pantry',
    id: item.id,
    item,
    updatedAt: item.updatedAt,
    lastOpId: 'op',
    serverUpdatedAtMs,
  };
}

const shoppingDoc = (item: ShoppingItem): RemoteDoc => ({
  entity: 'shopping',
  id: item.id,
  item,
  updatedAt: item.updatedAt,
  lastOpId: 'op',
  serverUpdatedAtMs: item.updatedAt,
});

const plan = (input: Partial<MergeInput>) =>
  planMerge({ localPantry: [], localShopping: [], locallyDeletedIds: [], remoteDocs: [], ...input });

const addedIds = (docs: RemoteDoc[]) => docs.map((doc) => doc.id);

describe('planMerge', () => {
  it('keeps the newer local item when both phones have it', () => {
    const result = plan({ localPantry: [pantryItem('local', 20)], remoteDocs: [pantryDoc(pantryItem('remote', 10))] });
    expect(result.removeRemote).toEqual([{ entity: 'pantry', id: 'remote', updatedAt: 10 }]);
    expect(result.removeLocal).toEqual([]);
    expect(result.addLocal).toEqual([]);
  });

  it('keeps the newer account item when both phones have it', () => {
    const result = plan({ localPantry: [pantryItem('local', 10)], remoteDocs: [pantryDoc(pantryItem('remote', 20))] });
    expect(result.removeLocal).toEqual([{ entity: 'pantry', id: 'local' }]);
    expect(result.removeRemote).toEqual([]);
    expect(addedIds(result.addLocal)).toEqual(['remote']);
  });

  it('lets the account win a tie', () => {
    const result = plan({ localPantry: [pantryItem('local', 10)], remoteDocs: [pantryDoc(pantryItem('remote', 10))] });
    expect(result.removeLocal).toEqual([{ entity: 'pantry', id: 'local' }]);
    expect(result.removeRemote).toEqual([]);
  });

  it('matches names regardless of accents, case and spaces', () => {
    const result = plan({
      localPantry: [pantryItem('local', 10, { name: 'feijao' })],
      remoteDocs: [pantryDoc(pantryItem('remote', 20, { name: 'Feijão ' }))],
    });
    expect(result.removeLocal).toEqual([{ entity: 'pantry', id: 'local' }]);
  });

  it('keeps the same name in another unit as another product', () => {
    const result = plan({
      localPantry: [pantryItem('local', 10, { unit: 'un' })],
      remoteDocs: [pantryDoc(pantryItem('remote', 20))],
    });
    expect(result.removeLocal).toEqual([]);
    expect(addedIds(result.addLocal)).toEqual(['remote']);
  });

  it('keeps both cartons of the side that wins', () => {
    const result = plan({
      localPantry: [pantryItem('first', 5), pantryItem('second', 30)],
      remoteDocs: [pantryDoc(pantryItem('remote', 20))],
    });
    expect(result.removeLocal).toEqual([]);
    expect(result.removeRemote).toEqual([{ entity: 'pantry', id: 'remote', updatedAt: 20 }]);
  });

  it('leaves two local cartons alone when the account has none', () => {
    const result = plan({ localPantry: [pantryItem('first', 5), pantryItem('second', 30)] });
    expect(result.removeLocal).toEqual([]);
  });

  it('leaves an item with the same id to the conflict rule', () => {
    const result = plan({ localPantry: [pantryItem('same', 10)], remoteDocs: [pantryDoc(pantryItem('same', 20))] });
    expect(result).toEqual({ removeLocal: [], removeRemote: [], addLocal: [], cursorMs: 20 });
  });

  it('compares manual list items, but not automatic ones', () => {
    const manual = plan({
      localShopping: [shoppingItem('local', 10)],
      remoteDocs: [shoppingDoc(shoppingItem('remote', 20))],
    });
    expect(manual.removeLocal).toEqual([{ entity: 'shopping', id: 'local' }]);

    const automatic = plan({
      localShopping: [shoppingItem('local', 10, { source: 'auto' })],
      remoteDocs: [shoppingDoc(shoppingItem('remote', 20, { source: 'auto' }))],
    });
    expect(automatic.removeLocal).toEqual([]);
  });

  it('does not add a deleted doc', () => {
    const tombstone: RemoteDoc = { ...pantryDoc(pantryItem('gone', 10)), item: null };
    const result = plan({ localPantry: [pantryItem('local', 5)], remoteDocs: [tombstone] });
    expect(result.addLocal).toEqual([]);
    expect(result.removeLocal).toEqual([]);
  });

  it('does not bring back an item deleted on this phone, nor let it beat a local one', () => {
    const result = plan({
      localPantry: [pantryItem('local', 5)],
      locallyDeletedIds: [{ entity: 'pantry', id: 'deleted' }],
      remoteDocs: [pantryDoc(pantryItem('deleted', 20))],
    });
    expect(result.addLocal).toEqual([]);
    expect(result.removeLocal).toEqual([]);
  });

  it('sets the cursor to the newest server time', () => {
    const result = plan({
      remoteDocs: [pantryDoc(pantryItem('a', 1), 500), pantryDoc(pantryItem('b', 1, { name: 'Rice' }), 900)],
    });
    expect(result.cursorMs).toBe(900);
    expect(plan({}).cursorMs).toBe(0);
  });
});
