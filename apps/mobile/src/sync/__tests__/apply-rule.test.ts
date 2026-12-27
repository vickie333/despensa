import type { PantryItem } from '@/domain/types';
import { planApply } from '@/sync/apply-rule';
import type { RemoteDoc } from '@/sync/types';

function pantryItem(overrides: Partial<PantryItem> = {}): PantryItem {
  return {
    id: 'a',
    name: 'Rice',
    category: 'grains',
    quantity: 1,
    minQuantity: 0,
    unit: 'kg',
    expiresOn: null,
    updatedAt: 5,
    ...overrides,
  };
}

function remoteDoc(item: PantryItem | null, updatedAt: number): RemoteDoc {
  return { entity: 'pantry', id: 'a', item, updatedAt, lastOpId: 'op', serverUpdatedAtMs: 1 };
}

describe('planApply', () => {
  it('skips entities with a local op', () => {
    const remote = remoteDoc(pantryItem({ quantity: 9, updatedAt: 10 }), 10);
    expect(planApply(pantryItem(), remote, true)).toBe('skip');
    expect(planApply(null, remote, true)).toBe('skip');
  });

  it('deletes on a newer or equal tombstone, ignores an older one', () => {
    expect(planApply(pantryItem({ updatedAt: 5 }), remoteDoc(null, 5), false)).toBe('delete');
    expect(planApply(pantryItem({ updatedAt: 5 }), remoteDoc(null, 6), false)).toBe('delete');
    expect(planApply(pantryItem({ updatedAt: 6 }), remoteDoc(null, 5), false)).toBe('skip');
    expect(planApply(null, remoteDoc(null, 5), false)).toBe('skip');
  });

  it('upserts a new item, or a newer or equal one with other content', () => {
    expect(planApply(null, remoteDoc(pantryItem(), 5), false)).toBe('upsert');
    expect(planApply(pantryItem(), remoteDoc(pantryItem({ quantity: 3, updatedAt: 6 }), 6), false)).toBe('upsert');
    expect(planApply(pantryItem(), remoteDoc(pantryItem({ quantity: 3 }), 5), false)).toBe('upsert');
  });

  it('ignores an older remote version', () => {
    expect(planApply(pantryItem({ updatedAt: 6 }), remoteDoc(pantryItem({ quantity: 3 }), 5), false)).toBe('skip');
  });

  it('ignores an echo of the same content', () => {
    expect(planApply(pantryItem(), remoteDoc(pantryItem(), 5), false)).toBe('skip');
  });
});
