import { nameAndUnitKey } from '@/domain/shopping';
import type { PantryItem, ShoppingItem } from '@/domain/types';
import { docKey, type EntityType, type RemoteDoc } from '@/sync/types';

export interface EntityRef {
  entity: EntityType;
  id: string;
}

export interface MergeInput {
  localPantry: PantryItem[];
  localShopping: ShoppingItem[];
  /** Items deleted on this phone whose delete has not been sent yet. */
  locallyDeletedIds: EntityRef[];
  /** Everything the account holds, tombstones included. */
  remoteDocs: RemoteDoc[];
}

export interface MergePlan {
  /** Local rows that lose to the account's version of the same product. */
  removeLocal: EntityRef[];
  /** Account docs that lose to this phone's version, with the version being replaced. */
  removeRemote: (EntityRef & { updatedAt: number })[];
  /** Account docs to write on this phone. */
  addLocal: RemoteDoc[];
  cursorMs: number;
}

type Item = PantryItem | ShoppingItem;

/**
 * Combines this phone's data with the account's. An item with the same id on both sides is
 * left alone: pushing the local row lets the conflict rule pick the version.
 *
 * Otherwise two items are the same product when they share name and unit. The side holding
 * the most recently edited one keeps all of its items for that product (two cartons with
 * different expiry dates stay two); the other side's are removed. On a tie the account wins.
 */
export function planMerge({ localPantry, localShopping, locallyDeletedIds, remoteDocs }: MergeInput): MergePlan {
  const remoteKeys = new Set(remoteDocs.map((doc) => docKey(doc.entity, doc.id)));
  const localKeys = new Set([
    ...localPantry.map((item) => docKey('pantry', item.id)),
    ...localShopping.map((item) => docKey('shopping', item.id)),
  ]);
  const deletedKeys = new Set(locallyDeletedIds.map(({ entity, id }) => docKey(entity, id)));
  const liveRemoteDocs = remoteDocs.filter(
    (doc) => doc.item !== null && !deletedKeys.has(docKey(doc.entity, doc.id)),
  );
  const remoteOnlyDocs = liveRemoteDocs.filter((doc) => !localKeys.has(docKey(doc.entity, doc.id)));

  const pantry = compareProducts(
    'pantry',
    localPantry.filter((item) => !remoteKeys.has(docKey('pantry', item.id))),
    itemsOf(remoteOnlyDocs, 'pantry'),
  );
  // Automatic list items already share fixed ids and are recomputed from the pantry.
  const shopping = compareProducts(
    'shopping',
    localShopping.filter((item) => item.source === 'manual' && !remoteKeys.has(docKey('shopping', item.id))),
    itemsOf(remoteOnlyDocs, 'shopping').filter(isManualShoppingItem),
  );

  const removeRemote = [...pantry.removeRemote, ...shopping.removeRemote];
  const removedRemoteKeys = new Set(removeRemote.map(({ entity, id }) => docKey(entity, id)));
  return {
    removeLocal: [...pantry.removeLocal, ...shopping.removeLocal],
    removeRemote,
    addLocal: remoteOnlyDocs.filter((doc) => !removedRemoteKeys.has(docKey(doc.entity, doc.id))),
    cursorMs: remoteDocs.reduce((newest, doc) => Math.max(newest, doc.serverUpdatedAtMs), 0),
  };
}

function itemsOf(docs: RemoteDoc[], entity: EntityType): Item[] {
  const items: Item[] = [];
  for (const doc of docs) {
    if (doc.entity === entity && doc.item !== null) items.push(doc.item);
  }
  return items;
}

function isManualShoppingItem(item: Item): boolean {
  return 'source' in item && item.source === 'manual';
}

function groupByProduct(items: Item[]): Map<string, Item[]> {
  const products = new Map<string, Item[]>();
  for (const item of items) {
    const key = nameAndUnitKey(item.name, item.unit);
    const group = products.get(key);
    if (group) group.push(item);
    else products.set(key, [item]);
  }
  return products;
}

const newestEdit = (items: Item[]) => Math.max(...items.map((item) => item.updatedAt));

/** For each product present on both sides, lists the items of the side that loses. */
function compareProducts(entity: EntityType, localItems: Item[], remoteItems: Item[]) {
  const removeLocal: MergePlan['removeLocal'] = [];
  const removeRemote: MergePlan['removeRemote'] = [];
  const remoteProducts = groupByProduct(remoteItems);

  for (const [key, localGroup] of groupByProduct(localItems)) {
    const remoteGroup = remoteProducts.get(key);
    if (!remoteGroup) continue;
    if (newestEdit(localGroup) > newestEdit(remoteGroup)) {
      removeRemote.push(...remoteGroup.map(({ id, updatedAt }) => ({ entity, id, updatedAt })));
    } else {
      removeLocal.push(...localGroup.map(({ id }) => ({ entity, id })));
    }
  }
  return { removeLocal, removeRemote };
}
